import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  ArrowLeft, ArrowRight, Bot, ChevronRight, Flag, Flame, Focus, Lightbulb, Maximize2,
  Minus, Plus, RotateCcw, Shield, Snowflake, Trophy, Volume2, VolumeX, Wind, X, Zap,
} from 'lucide-react';
import { REWARD_POINTS } from '../../game/boardThemes';
import { soundEngine } from '../../lib/soundEngine';
import { triggerHapticImpact } from '../../native/mobileBridge';
import { SUMMIT, type Island } from '../ascent';
import type { Challenge } from './courses';
import {
  botAction, canArm, MAX_CHARGE, newRace, POWERS, puzzleAt, resolveRace,
  type RaceAction, type RaceMove, type RaceState, type Seat, type Power,
} from './raceEngine';
import { OnlineRace } from './OnlineRace';
import { mountBoard, TRANSITION_DURATION_MS, type BoardFrame } from './scene';
import './race.css';

export type RaceMode = 'pass' | 'bot' | 'online';
type Props = {
  island: Island; mode: RaceMode; muted: boolean; toggleMute: () => void; onLeave: () => void;
  reduced: boolean; grantPoints: (points: number, label: string) => void;
  snapshot: MutableRefObject<() => Record<string, unknown>>;
};
type MatchProps = Props & {
  state: RaceState; seat?: Seat; code?: string; round?: number;
  submit: (action: RaceAction) => Promise<void>; restart?: () => void;
};

const TITLES = { physics: 'Sky Launcher', biology: 'Fern Hollow', chemistry: 'Crystal Lift', optics: 'Cloud Beacon' };
const PLAYER = ['Yellow', 'Red'];
const powers = ['gust', 'ice', 'shield'] as const;
const chemistryPowers = [...powers, 'fire'] as const;
const icons = { gust: Wind, ice: Snowflake, shield: Shield, fire: Flame };
const choiceName = (q: Challenge, value: number) => q.choices?.[value] ?? `${value} ${q.unit}`;

function instrumentSetting(q: Challenge, value: number | null) {
  if (value === null) return 0.5;
  return q.preview?.[value] ?? (value - q.min!) / (q.max! - q.min!);
}

export default function Race(props: Props) {
  const { mode, island, snapshot } = props;
  const [match, setMatch] = useState(() => newRace(island));
  const [round, setRound] = useState(0);
  const submit = useCallback(async (action: RaceAction) => {
    setMatch(s => resolveRace(s, action));
  }, []);
  function restart() {
    setRound(r => r + 1);
    setMatch(newRace(island, (match.variant + 1) % 3));
  }
  useEffect(() => {
    if (mode === 'online') snapshot.current = () => ({ screen: 'science_race', mode, phase: 'room', island });
  }, [mode, island, snapshot]);
  return <div className="sa-root race-root" id="science-ascent">
    {mode === 'online' ?
      <OnlineRace island={island} reduced={props.reduced} onLeave={props.onLeave} renderMatch={(state, seat, send, code) =>
        <Match {...props} state={state} seat={seat} submit={send} code={code} />} /> :
      <Match {...props} state={match} round={round} submit={submit} restart={restart} />}
  </div>;
}

function RaceChip({ seat }: { seat: Seat }) {
  return <span className={'race-chip seat-' + seat} aria-hidden="true">
    <svg viewBox="0 0 16 16" fill="none">
      {seat === 0
        ? <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" stroke="#fde047" strokeWidth="2.8" />
        : <polygon points="8,2.2 14.2,13.4 1.8,13.4" stroke="#ff6b6b" strokeWidth="2.6" strokeLinejoin="round" />}
    </svg>
  </span>;
}

function Board({ frame }: { frame: BoardFrame }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(frame);
  live.current = frame;
  const [fallback, setFallback] = useState(false);
  const { state } = frame;
  useEffect(() => {
    const element = canvas.current!;
    let dispose: (() => void) | undefined;
    const start = requestAnimationFrame(() => {
      try { dispose = mountBoard(element, state.island, () => live.current); }
      catch { setFallback(true); }
    });
    return () => { cancelAnimationFrame(start); dispose?.(); };
  }, [state.island]);
  return fallback ? <div className="race-fallback">
    <p>3D unavailable · Compact course</p>
    {Array.from({ length: SUMMIT + 1 }, (_, i) => SUMMIT - i).map(n =>
      <div key={n}>L{n} · {n === SUMMIT ? 'Summit' : puzzleAt(state, 0, n).title}
        {state.board.map((tier, i) => tier === n && <RaceChip key={i} seat={i as Seat} />)}</div>)}
  </div> : <canvas className="race-canvas" ref={canvas}
    aria-label={`3D space course with ${SUMMIT + 1} diagonal tiers. Yellow on L${state.board[0]}, Red on L${state.board[1]}. Drag space to orbit.`} />;
}

function PlayerChip({ state, seat, mode, own }: { state: RaceState; seat: Seat; mode: RaceMode; own?: Seat }) {
  const active = state.winner === null ? state.turn === seat : state.winner === seat;
  const name = mode === 'bot' && seat === 1 ? 'Bot' : own === seat ? 'You' : PLAYER[seat];
  return <div className={'race-hud-chip seat-' + seat} data-active={active}>
    <span className="race-avatar">
      <RaceChip seat={seat} />
      {state.burning[seat] && <Flame size={12} aria-label="On fire" />}
    </span>
    <span className="race-hud-name">{name}</span>
    <b className="race-hud-lvl">L{state.board[seat]}</b>
    <span className="race-charge" aria-label={state.energy[seat] + ' energy'}>
      {Array.from({ length: MAX_CHARGE }, (_, i) => <i key={i} data-lit={i < state.energy[seat]} />)}
    </span>
    {state.frozen[seat] && <Snowflake size={13} className="race-status-ico" aria-label="Frozen" />}
    {state.shield[seat] && <Shield size={13} className="race-status-ico" aria-label="Shielded" />}
  </div>;
}

function feedback(state: RaceState, move: RaceMove) {
  const q = puzzleAt(state, move.actor, move.from[move.actor]);
  if (!move.correct) {
    return q.wrong?.[move.answer] ?? `${choiceName(q, move.answer)} was too ${move.answer < q.answer ? 'low' : 'high'}. ${q.hint}`;
  }
  return q.explanation;
}

function resultLine(move: RaceMove, state: RaceState) {
  if (move.thawed) return move.correct ? 'Correct · Ice melted' : 'Ice melted · Try again';
  if (!move.correct) return 'Missed · Stay put';
  if (move.blocked) return 'Climbed · Attack blocked';
  if (move.power === 'gust') return 'Climbed · Rival pushed back';
  if (move.power === 'ice') return 'Climbed · Rival frozen';
  if (move.power === 'shield') return 'Climbed · Shield up';
  if (state.burning[move.actor]) return 'On fire · Up two tiers';
  return 'Correct · Up one tier';
}

function Controls({ q, value, select }: { q: Challenge; value: number | null; select: (n: number) => void }) {
  if (q.choices) {
    return <div role="group" aria-label={q.title} className="race-options">
      {q.choices.map((option, i) => <button type="button" key={option} aria-pressed={i === value}
        className="sa-btn race-opt-btn" onClick={() => select(i)}>{option}</button>)}
    </div>;
  }
  const v = value ?? q.initial!;
  const step = q.step ?? 1;
  return <div className="race-setting">
    <button type="button" className="sa-btn race-step-btn" aria-label="Decrease setting" disabled={v <= q.min!}
      onClick={() => select(v - step)}><Minus size={17} /></button>
    <input aria-label={q.title + ' in ' + q.unit} aria-valuetext={choiceName(q, v)} type="range"
      value={v} onChange={e => select(e.target.valueAsNumber)} min={q.min} max={q.max} step={step} />
    <button type="button" className="sa-btn race-step-btn" aria-label="Increase setting" disabled={v >= q.max!}
      onClick={() => select(v + step)}><Plus size={17} /></button>
    <output className="race-readout" aria-live="off">{choiceName(q, v)}</output>
  </div>;
}

function Match({ state, mode, seat, muted, toggleMute, onLeave, submit, restart, reduced, snapshot, grantPoints, code, round = 0 }: MatchProps) {
  const { island, turn, last, turnCount, winner } = state;
  const [reviewed, setReviewed] = useState(0);
  const [answeringAt, setAnsweringAt] = useState<number | null>(null);
  const [animatingTurn, setAnimatingTurn] = useState<number | null>(null);
  const [focusStage, setFocusStage] = useState(false);
  const [error, setError] = useState(false);
  const [hint, setHint] = useState(false);
  const [selection, setSelection] = useState<{ value: number; at: number }>();
  const [armed, setArmed] = useState<{ id: Power; at: number }>();
  const [waiting, setWaiting] = useState<number>();
  const [botMove, setBotMove] = useState<RaceAction | null>(null);
  const [clearances, setClearances] = useState({ top: 0.10, bottom: 0.10 });
  const hudRef = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const paid = useRef(turnCount);
  const origin = useRef(0);
  const lastHuman = useRef<RaceMove | null>(null);

  useEffect(() => {
    if (round === 0) return;
    setReviewed(0);
    setAnsweringAt(null);
    setAnimatingTurn(null);
    setError(false);
    setHint(false);
    setSelection(undefined);
    setArmed(undefined);
    setWaiting(undefined);
    setBotMove(null);
    paid.current = 0;
    lastHuman.current = null;
  }, [round]);

  const won = winner !== null;
  const botTurn = mode === 'bot' && turn === 1 && !won;
  const otherDevice = mode === 'online' && seat !== turn;
  const animating = !reduced && animatingTurn === turnCount;
  const review = !!last && !animating && (turnCount > reviewed || won);
  const canInteract = !won && !review && !animating && !otherDevice && !botTurn && waiting !== turnCount;
  const inputOpen = canInteract && answeringAt === turnCount;
  const actor = (review || animating) && last ? last.actor : turn;
  const tier = (review || animating) && last ? last.from[actor] : state.board[actor];
  const q = puzzleAt(state, actor, tier);
  const isSliderStage = !q.choices;
  const chosen = selection?.at === turnCount ? selection.value : q.initial ?? null;
  const power = armed?.at === turnCount ? armed.id : null;
  const displayValue = (review || animating) && last ? last.answer : chosen;
  const min = q.min ?? 0;
  const max = q.max ?? (q.choices!.length - 1);
  const setting = instrumentSetting(q, displayValue);
  const label = mode === 'bot' && actor === 1 ? 'Bot' : PLAYER[actor];

  useEffect(() => {
    if (!last || paid.current >= turnCount) return;
    paid.current = turnCount;
    if (mode === 'bot' && last.actor === 0) lastHuman.current = last;
    if (last.correct && (mode !== 'bot' || last.actor === 0) && (seat === undefined || last.actor === seat)) {
      grantPoints(won ? REWARD_POINTS.MATCH_WIN : REWARD_POINTS.CORRECT_ANSWER, won ? 'Summit' : 'Race');
    }
    soundEngine.play(won ? 'victory' : last.correct ? 'correct' : 'wrong');
    triggerHapticImpact(last.correct ? 'medium' : 'light');
    setHint(false);
    setError(false);
    setAnsweringAt(null);
    if (!reduced) {
      setAnimatingTurn(turnCount);
      const timer = window.setTimeout(() => setAnimatingTurn(curr => (curr === turnCount ? null : curr)), TRANSITION_DURATION_MS);
      return () => clearTimeout(timer);
    }
    setAnimatingTurn(null);
  }, [last, turnCount, mode, seat, grantPoints, won, reduced]);

  useEffect(() => {
    if (!botTurn) { setBotMove(null); return; }
    const action = botAction(state);
    const think = window.setTimeout(() => setBotMove(action), reduced ? 240 : 1480);
    const play = window.setTimeout(() => { void submit(action); }, reduced ? 680 : 2620);
    return () => { clearTimeout(think); clearTimeout(play); };
  }, [botTurn, state, reduced, submit]);

  useEffect(() => {
    const phase = won ? 'finished'
      : animating ? 'animating'
      : botTurn ? 'bot'
      : review ? 'result'
      : otherDevice ? 'watching'
      : inputOpen ? 'answering'
      : canInteract ? 'ready'
      : 'sending';
    snapshot.current = () => ({
      screen: 'science_race', mode, island, turn, turnCount, board: state.board, seat, phase,
      energy: state.energy, shield: state.shield, frozen: state.frozen, burning: state.burning,
      winner, variant: state.variant, tier, summit: SUMMIT,
      overview: !focusStage, focusStage, inputOpen, isSliderStage,
      power, last, hint: hint ? q.hint : null,
      question: { title: q.title, prompt: q.prompt, evidence: q.evidence, choices: q.choices, value: displayValue, min, max, unit: q.unit },
    });
  });

  const select = (value: number) => {
    if (!canInteract) return;
    if (!inputOpen) setAnsweringAt(turnCount);
    setSelection({ at: turnCount, value: Math.max(min, Math.min(max, value)) });
  };

  const adjust = (fraction: number | null) => {
    if (fraction === 0) { origin.current = chosen ?? min; return; }
    if (fraction === null) {
      select(chosen === null || chosen >= max ? min : chosen + 1);
      return;
    }
    const step = q.step ?? 1;
    const raw = origin.current + fraction * (max - min);
    select(min + Math.round((raw - min) / step) * step);
  };

  const send = async () => {
    if (!canInteract || chosen === null) return;
    setWaiting(turnCount);
    setError(false);
    try { await submit({ answer: chosen, power }); }
    catch { setWaiting(undefined); setError(true); }
  };

  const openAnswer = useCallback(() => {
    if (!canInteract) return;
    triggerHapticImpact('light');
    setAnsweringAt(turnCount);
  }, [canInteract, turnCount]);

  const botAim = botTurn && botMove ? puzzleAt(state, 1, state.board[1]) : null;
  const previousTurn = mode === 'bot' && last?.actor === 1 ? lastHuman.current : null;
  const boosted = !state.frozen[turn] && (state.burning[turn] || power === 'fire');
  const showPowersRow = state.energy[turn] > 0 || state.frozen[turn] || state.burning[turn];

  // Dynamically measure actual top HUD & bottom dock/CTA heights so ALL 5 levels stay
  // strictly unobstructed across portrait, landscape, powers strip, hints, and safe insets.
  useLayoutEffect(() => {
    const measure = () => {
      const vh = Math.max(1, window.innerHeight);
      const hr = hudRef.current?.getBoundingClientRect();
      const br = bottomRef.current?.getBoundingClientRect();
      const top = hr && hr.height > 0 ? Math.min(0.32, (hr.bottom + 8) / vh) : 0.09;
      const bottom = br && br.height > 0 ? Math.min(0.58, (vh - br.top + 10) / vh) : 0.08;
      setClearances(prev =>
        Math.abs(prev.top - top) < 0.004 && Math.abs(prev.bottom - bottom) < 0.004
          ? prev
          : { top, bottom },
      );
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (hudRef.current) ro?.observe(hudRef.current);
    if (bottomRef.current) ro?.observe(bottomRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [inputOpen, review, hint, showPowersRow, botTurn, animating, won, error]);

  const frame: BoardFrame = {
    state, focusStage,
    hudClearance: clearances.top,
    dockClearance: clearances.bottom,
    setting, reduced,
    showResult: review || animating, interactive: inputOpen,
    adjust, select, boosted,
    onTapActiveDeck: canInteract && !inputOpen ? openAnswer : undefined,
  };
  if (botAim && botMove) {
    frame.showResult = false;
    frame.setting = instrumentSetting(botAim, botMove.answer);
  }

  const turnPillText = won
    ? `${mode === 'bot' && winner === 1 ? 'BOT' : PLAYER[winner].toUpperCase()} WINS!`
    : animating && last
      ? (mode === 'bot' ? (last.actor === 0 ? 'YOUR MOVE' : "BOT'S MOVE") : `${PLAYER[last.actor].toUpperCase()} MOVING`)
    : botTurn ? "BOT'S TURN"
    : mode === 'bot' ? 'YOUR TURN'
    : mode === 'online' ? (seat === turn ? 'YOUR TURN' : `${PLAYER[turn].toUpperCase()}'S TURN`)
    : `${PLAYER[turn].toUpperCase()}'S TURN`;

  const turnPillTone = won ? 'win'
    : animating && last ? (last.actor === 1 ? 'red' : 'gold')
    : (botTurn || turn === 1) ? 'red' : 'gold';

  return <div className="race-viewport">
    {/* Full-Screen 3D Space Board */}
    <Board frame={frame} />

    {/* Floating Minimalist Top HUD (Matches Main App Neo-Lounge Reference) */}
    <header className="race-hud-top" ref={hudRef}>
      <div className="race-hud-scores" aria-label={`${TITLES[island]} scores`}>
        <PlayerChip state={state} seat={0} mode={mode} own={seat} />
        <span className="race-hud-divider" aria-hidden="true" />
        <PlayerChip state={state} seat={1} mode={mode} own={seat} />
      </div>

      <div className="race-turn-pill" data-tone={turnPillTone} role="status" aria-live="polite">
        {turnPillText}
        {code && <span className="race-room-tag">{code}</span>}
      </div>

      <div className="race-hud-tools">
        <button type="button" className="sa-icon race-view-toggle" aria-pressed={focusStage}
          aria-label={focusStage ? 'Show all levels' : 'Zoom to active stage'}
          title={focusStage ? 'Show all levels' : 'Zoom to active stage'}
          onClick={() => { triggerHapticImpact('light'); setFocusStage(v => !v); }}>
          {focusStage ? <Maximize2 size={17} /> : <Focus size={17} />}
        </button>
        <button type="button" className="sa-icon" aria-label={muted ? 'Unmute sound' : 'Mute sound'} onClick={toggleMute}>
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <button type="button" className="sa-icon" aria-label="Back to islands" onClick={onLeave}>
          <ArrowLeft size={18} />
        </button>
      </div>
    </header>

    {/* Progressive Contextual Bottom Overlay: Inputs ONLY Appear When Answering */}
    <div className="race-overlay-bottom" ref={bottomRef} data-phase={inputOpen ? 'answering' : review ? 'review' : 'idle'}>
      {canInteract && !inputOpen && (
        <div className="race-ready-wrap">
          <button id="btn-race-ready" type="button" className="race-ready-pill" onClick={openAnswer}>
            <span className="race-ready-badge">L{tier + 1}/{SUMMIT}</span>
            <span>READY · {q.title.toUpperCase()}</span>
            <ArrowRight size={17} />
          </button>
        </div>
      )}

      {inputOpen && (
        <main className={`race-dock ${isSliderStage ? 'race-dock-slider' : 'race-dock-choices'}`}
          aria-label={`${q.title} puzzle`}>
          <div className="race-dock-head">
            <span className={'race-kicker seat-' + turn}>
              <RaceChip seat={turn} />
              <strong>{q.title}</strong>
              <span className="race-round"><Flag size={11} /> L{tier + 1}/{SUMMIT}</span>
            </span>
            <div className="race-dock-head-btns">
              <button type="button" className="race-mini-btn" aria-expanded={hint} aria-label="Hint"
                onClick={() => setHint(v => !v)}>
                <Lightbulb size={15} />
              </button>
              <button type="button" className="race-mini-btn" aria-label="Peek at 3D board"
                title="Hide controls & inspect 3D board"
                onClick={() => setAnsweringAt(null)}>
                <X size={15} />
              </button>
            </div>
          </div>

          {q.evidence && <p className="race-evidence">{q.evidence}</p>}
          <p className="race-prompt">{q.prompt}</p>
          {hint && <p className="race-note">{q.hint}</p>}

          <form onSubmit={event => { event.preventDefault(); void send(); }}>
            <fieldset disabled={!canInteract}>
              <div className={isSliderStage ? 'race-slider-bar' : 'race-choice-stack'}>
                <Controls q={q} value={chosen} select={select} />
                <button className="sa-btn sa-primary race-submit" disabled={chosen === null} type="submit">
                  <span>{waiting === turnCount ? 'Sending…' : q.action}</span>
                  <ChevronRight size={17} />
                </button>
              </div>

              {error && <p role="alert" className="race-note">Move not sent. Check connection and try again.</p>}

              {showPowersRow && (
                <div className="race-powers-wrap">
                  <div className="race-powers" data-chem={island === 'chemistry'} role="group" aria-label="Arm a power">
                    {(island === 'chemistry' ? chemistryPowers : powers).map(id => {
                      const Icon = icons[id];
                      return <button key={id} type="button" className="race-power" data-power={id}
                        data-lit={id === 'fire' && state.burning[turn]}
                        title={POWERS[id].detail} aria-pressed={power === id} disabled={!canArm(state, id)}
                        onClick={() => setArmed(power === id ? undefined : { id, at: turnCount })}>
                        <Icon size={14} />{POWERS[id].name}<b>{POWERS[id].cost}<Zap size={10} /></b>
                      </button>;
                    })}
                  </div>
                  {(state.frozen[turn] || power || state.burning[turn]) && (
                    <p className="race-power-copy" aria-live="polite">
                      {state.frozen[turn] ? 'Frozen · Answer to thaw.'
                        : power ? `Armed · ${POWERS[power].detail}`
                        : 'On fire! Each correct answer climbs two tiers.'}
                    </p>
                  )}
                </div>
              )}
            </fieldset>
          </form>
        </main>
      )}

      {review && !botTurn && (
        <section className="race-result-card" role="status" aria-live="polite">
          <div className="race-result-copy">
            <span className={'race-kicker seat-' + last.actor}>
              <RaceChip seat={last.actor} />
              {label} · {q.title}
            </span>
            <h2>{won ? <><Trophy size={20} />{label} wins!</> : resultLine(last, state)}</h2>
            {previousTurn ? (
              <>
                <p className="race-result-sub">Bot chose {choiceName(q, last.answer)}.</p>
                <p className="race-result-text"><strong>You · {resultLine(previousTurn, state)}:</strong> {feedback(state, previousTurn)}</p>
              </>
            ) : (
              <p className="race-result-text">{feedback(state, last)}</p>
            )}
          </div>
          <div className="race-result-actions">
            {won ? (
              <>
                {restart && <button type="button" className="sa-btn sa-primary" onClick={restart}><RotateCcw size={16} />Race again</button>}
                <button type="button" className="sa-btn" onClick={onLeave}>Back to islands</button>
              </>
            ) : (
              <button type="button" className="sa-btn sa-primary race-continue" onClick={() => setReviewed(turnCount)}>
                {otherDevice ? `Watch ${PLAYER[turn]}` : mode === 'pass' ? `Pass to ${PLAYER[turn]}` : 'Your turn'}
                <ArrowRight size={17} />
              </button>
            )}
          </div>
        </section>
      )}

      {botTurn && !won && !animating && (
        <div className="race-status-pill" role="status" aria-live="polite">
          <Bot size={16} />
          <span>{botAim ? `Bot adjusts ${botAim.title.toLowerCase()}…` : 'Bot is planning…'}</span>
        </div>
      )}

      {otherDevice && !review && !animating && !won && (
        <div className="race-status-pill" role="status" aria-live="polite">
          <span>Waiting for {label} to play…</span>
        </div>
      )}
    </div>
  </div>;
}
