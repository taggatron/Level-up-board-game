import { lazy, Suspense, useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  ArrowLeft, Atom, Bot, Check, Diamond, Flag, FlaskConical, Leaf, Maximize2, Minimize2,
  RotateCcw, Sparkles, Star, Users, Volume2, VolumeX, Wifi,
} from 'lucide-react';
import type { RaceMode } from './race/Race';
import { triggerHapticImpact } from '../native/mobileBridge';
import { soundEngine } from '../lib/soundEngine';
import { REWARD_POINTS } from '../game/boardThemes';
import { ISLANDS, SUMMIT, activate, climbAfterSuccess, freshClimb, loadExpedition, saveExpedition, type Climb, type Island } from './ascent';
import { GameContext } from './Stage';
import { SpaceBackdrop } from './SpaceBackdrop';
import { PHYSICS, Physics } from './Physics';
import { CHEMISTRY, Chemistry } from './Chemistry';
import { BIOLOGY, Biology } from './Biology';
import { OPTICS, Optics } from './Optics';
import physicsArt from './art/physics.webp';
import chemistryArt from './art/chemistry.webp';
import biologyArt from './art/microscope.webp';
import opticsArt from './art/beacon.webp';
import './science.css';

const Race = lazy(() => import('./race/Race'));
const MODES = [
  { id: 'bot', label: 'Vs bot', Icon: Bot },
  { id: 'pass', label: 'Pass & Play', Icon: Users },
  { id: 'online', label: 'Online', Icon: Wifi },
  { id: 'practice', label: 'Practice', Icon: FlaskConical },
] as const;

const WORLDS = {
  physics: {
    title: 'Sky Launcher', subject: 'Physics', puzzles: PHYSICS, Scene: Physics, Icon: Atom,
    art: physicsArt, artPos: 'center 45%',
    links: 'Rail launch · Flight gate · Bungee · Winch',
  },
  chemistry: {
    title: 'Crystal Lift', subject: 'Chemistry', puzzles: CHEMISTRY, Scene: Chemistry, Icon: FlaskConical,
    art: chemistryArt, artPos: 'center 48%',
    links: 'Glass gas tubes · Fizz siphon · CO₂ lift',
  },
  biology: {
    title: 'Fern Hollow', subject: 'Biology', puzzles: BIOLOGY, Scene: Biology, Icon: Leaf,
    art: biologyArt, artPos: 'center 42%',
    links: 'Leaf conveyor · Slide track · DNA helix',
  },
  optics: {
    title: 'Cloud Beacon', subject: 'Optics', puzzles: OPTICS, Scene: Optics, Icon: Sparkles,
    art: opticsArt, artPos: 'center 36%',
    links: 'Mirror beam · Prism rays · Beacon light',
  },
};

type Props = {
  muted: boolean;
  toggleMute: () => void;
  onLeave: () => void;
  grantPoints: (points: number, label: string) => void;
  points: number;
  toast: string | undefined;
  hardwareBack: MutableRefObject<(() => void) | null>;
  snapshot: MutableRefObject<() => Record<string, unknown>>;
};

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return reduced;
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

export default function ScienceAscent({ muted, toggleMute, onLeave, grantPoints, points, toast, hardwareBack, snapshot }: Props) {
  const reduced = useReducedMotion();
  const [progress, setProgress] = useState(loadExpedition);
  const [current, setCurrent] = useState<Island | null>(null);
  const [mode, setMode] = useState<RaceMode | 'practice'>('bot');
  const [round, setRound] = useState(0);
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState('');
  const [gain, setGain] = useState(0);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const root = useRef<HTMLDivElement>(null);
  const data = useRef<Record<string, unknown>>({});
  const report = useCallback((state: Record<string, unknown>) => { data.current = state; }, []);
  const live = useRef(progress);
  const answered = useRef(false);
  const completed = ISLANDS.filter(id => progress[id].summits > 0).length;
  const world = current && WORLDS[current];
  const climb = current && progress[current];

  function save(id: Island, state: Climb) {
    const next = { ...live.current, [id]: state };
    live.current = next;
    setProgress(next);
    saveExpedition(next);
  }

  const back = useCallback(() => {
    triggerHapticImpact('light');
    if (current) setCurrent(null);
    else onLeave();
  }, [current, onLeave]);

  useEffect(() => {
    hardwareBack.current = back;
    function key(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if ((event.target as HTMLElement)?.closest('input:not([type=range]),textarea,select,[contenteditable]')) return;
      if (event.key.toLowerCase() === 'f') toggleFullscreen();
      if (event.key === 'Escape' && !document.fullscreenElement) back();
    }
    function resize() { setFullscreen(!!document.fullscreenElement); }
    document.addEventListener('fullscreenchange', resize);
    window.addEventListener('keydown', key);
    return () => {
      hardwareBack.current = null;
      document.removeEventListener('fullscreenchange', resize);
      window.removeEventListener('keydown', key);
    };
  }, [back, hardwareBack]);

  useEffect(() => {
    root.current?.scrollTo(0, 0);
    if (!current) root.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, [round, current]);

  useEffect(() => {
    if (mode !== 'practice' && current) return;
    snapshot.current = () => ({
      screen: 'science_ascent', mode: mode === 'practice' ? 'solo' : mode, island: current, progress, summit: SUMMIT,
      ...(current && world ? {
        index, level: progress[current].level, gain, solved: !!gain, feedback: message,
        question: root.current?.querySelector('.sa-prompt')?.textContent,
        puzzle: data.current,
      } : { phase: 'islands', completed }),
    });
  }, [current, mode, world, progress, gain, message, completed, snapshot, index]);

  function play(id: Island) {
    if (mode !== 'practice') {
      soundEngine.play('turn_start');
      triggerHapticImpact('light');
      setCurrent(id);
      return;
    }
    const existing = live.current[id];
    const state = existing.level === SUMMIT ? freshClimb(existing) : existing;
    if (state !== existing) save(id, state);
    data.current = {};
    answered.current = false;
    setCurrent(id);
    setRound(r => r + 1);
    setIndex(state.cursor % WORLDS[id].puzzles.length);
    setGain(0);
    setMessage('');
    soundEngine.play('turn_start');
    triggerHapticImpact('light');
  }

  const onMiss = useCallback((feedback: string) => {
    if (!current || answered.current) return;
    setMessage(feedback);
    if (!feedback) return;
    const state = live.current[current];
    if (!state.missed) save(current, { ...state, missed: true });
    soundEngine.play('wrong');
    triggerHapticImpact('light');
  }, [current]);

  const onSolve = useCallback((feedback: string) => {
    if (!current || answered.current) return;
    answered.current = true;
    const state = live.current[current];
    const next = climbAfterSuccess(current, state);
    const won = next.level === SUMMIT;
    save(current, next);
    setMessage(feedback);
    setGain(next.level - state.level);
    soundEngine.play(won ? 'victory' : 'correct');
    triggerHapticImpact('medium');
    grantPoints(won ? REWARD_POINTS.MATCH_WIN : REWARD_POINTS.CORRECT_ANSWER, won ? 'Summit' : 'Correct');
  }, [current, grantPoints]);

  function powerUp() {
    if (!current) return;
    const state = live.current[current];
    const powered = activate(state);
    if (powered === state) return;
    save(current, powered);
    soundEngine.play('move');
    triggerHapticImpact('medium');
  }

  const Scene = world?.Scene;
  if (current && mode !== 'practice') {
    return <Suspense fallback={<div className="sa-loading" role="status">Building the course…</div>}>
      <Race mode={mode} island={current} reduced={reduced} muted={muted} toggleMute={toggleMute}
        onLeave={back} grantPoints={grantPoints} snapshot={snapshot} />
    </Suspense>;
  }
  return <div className="sa-root" id="science-ascent" ref={root}>
    <SpaceBackdrop palette={current ?? 'atlas'} reduced={reduced} />
    <header className="sa-header">
      <button className="sa-icon" aria-label={current ? 'Back to islands' : 'Back to main menu'} onClick={back}>
        <ArrowLeft size={21} />
      </button>
      {world && climb ? <div className="sa-location">
        <span className="sa-label">{world.subject} · Level {climb.level} / {SUMMIT}</span>
        <h1>{world.title}</h1>
      </div> : <span className="sa-label sa-mode">Orbital Science Courses</span>}
      <div className="sa-tools">
        <span aria-label={points + ' points'} className="sa-score"><Diamond size={16} />{points}</span>
        {current && !gain && <button className="sa-icon" aria-label="Reset this puzzle" onClick={() => play(current)}>
          <RotateCcw size={19} />
        </button>}
        {document.fullscreenEnabled && <button className="sa-icon sa-full" onClick={toggleFullscreen}
          aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}>
          {fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
        </button>}
        <button className="sa-icon" aria-label={muted ? 'Unmute sound' : 'Mute sound'} onClick={toggleMute}>
          {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
        </button>
      </div>
    </header>
    {current && Scene && climb ? <GameContext.Provider value={{
      climb, gain, message, island: current, powerUp, toast,
      next: () => climb.level === SUMMIT ? back() : play(current),
    }}>
      <Scene key={round} index={index} solved={!!gain} onMiss={onMiss} onSolve={onSolve} report={report} reduced={reduced} />
    </GameContext.Provider> :
    <main className="sa-atlas sa-atlas-select">
      <div className="sa-title">
        <h1 tabIndex={-1}>Science <em>Ascent</em></h1>
        <p>{mode === 'practice' ? 'Practise the interactive apparatus puzzles at your own pace.' :
          mode === 'online' ? 'Choose a course to host or enter a race code.' :
          mode === 'pass' ? 'Two players, one device. Race diagonally to the golden summit.' :
          'Race the bot across four linked orbital stages. First to L4 wins.'}</p>
      </div>
      <div className="sa-mode-switch" role="group" aria-label="Game mode">
        {MODES.map(({id,label,Icon}) => <button key={id} type="button" id={'sa-mode-'+id}
          aria-pressed={mode === id} onClick={() => setMode(id)}><Icon size={17}/>{label}</button>)}
      </div>
      <div className="sa-islands">
        {ISLANDS.map(id => {
          const { level, summits } = progress[id];
          const done = level === SUMMIT;
          const WorldIcon = WORLDS[id].Icon;
          return <button key={id} id={'island-' + id} className={'sa-island sa-card-' + id} onClick={() => play(id)}>
            <span className="sa-card-art" aria-hidden="true">
              <img
                src={WORLDS[id].art}
                alt=""
                draggable={false}
                decoding="async"
                className="sa-card-img"
                style={{ objectPosition: WORLDS[id].artPos }}
              />
              <span className="sa-card-emblem"><WorldIcon size={18} /></span>
            </span>
            <span className="sa-island-name">
              <span className="sa-label">{WORLDS[id].subject}</span>
              <strong>{WORLDS[id].title}</strong>
              <span className="sa-card-links">{WORLDS[id].links}</span>
              <span className="sa-island-level">{mode !== 'practice' ?
                <><Flag size={12} />{mode === 'online' ? 'Host or join' : 'Race in 3D'}</> : done ? <><Check size={15} />Replay course</> :
                level > 0 ? `Resume · ${level}/${SUMMIT}` : <><Flag size={12} />Start climb</>}</span>
            </span>
            {mode === 'practice' && !!summits && <Star className="sa-star" size={22} fill="currentColor" />}
          </button>;
        })}
      </div>
      {mode === 'practice' && <div className="sa-summits"><Star size={18} fill="currentColor" />{completed} / 4 summits</div>}
    </main>}
  </div>;
}
