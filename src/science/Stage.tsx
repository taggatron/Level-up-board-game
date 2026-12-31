import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight, Check, Flag, Flame, Lightbulb, LockKeyhole, Orbit, Rocket, Sparkles } from 'lucide-react';
import { POWERS, SUMMIT, type Climb, type Island } from './ascent';
import { REWARD_POINTS } from '../game/boardThemes';

export interface LevelProps {
  index: number;
  solved: boolean;
  reduced: boolean;
  onSolve: (explanation: string) => void;
  onMiss: (message: string) => void;
  report: (state: Record<string, unknown>) => void;
}

type Game = {
  island: Island;
  climb: Climb;
  gain: number;
  message: string;
  next: () => void;
  powerUp: () => void;
  toast?: string;
};

const successTitles: Record<Island, string> = {
  physics: 'Landed!', chemistry: 'Lift powered!', biology: 'Cell mapped!', optics: 'Beacon lit!',
};
export const GameContext = createContext<Game | null>(null);

export function Counter({ style }: { style?: CSSProperties }) {
  const uid = useId().replace(/:/g, '');
  const sideGrad = `${uid}-side`;
  const wallGrad = `${uid}-wall`;
  const faceGrad = `${uid}-face`;
  return <span className="sa-token" aria-hidden="true" style={style}>
    <svg className="sa-token-svg" viewBox="0 0 100 76" fill="none">
      <defs>
        <linearGradient id={sideGrad} x1="0" y1="0" x2="1" y2="0.18">
          <stop offset="0%" stopColor="#a85a08" />
          <stop offset="16%" stopColor="#ffd450" />
          <stop offset="72%" stopColor="#df8b0e" />
          <stop offset="100%" stopColor="#9c4e06" />
        </linearGradient>
        <linearGradient id={wallGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8f4906" />
          <stop offset="60%" stopColor="#c4740d" />
          <stop offset="100%" stopColor="#e59a18" />
        </linearGradient>
        <linearGradient id={faceGrad} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0%" stopColor="#fffb9c" />
          <stop offset="58%" stopColor="#ffce1a" />
          <stop offset="100%" stopColor="#f7b914" />
        </linearGradient>
      </defs>
      <path
        fillRule="evenodd"
        fill={`url(#${sideGrad})`}
        d="M19 14 H81 A13 11 0 0 1 94 25 V59 A13 11 0 0 1 81 70 H19 A13 11 0 0 1 6 59 V25 A13 11 0 0 1 19 14 Z M29 25 A4 4 0 0 0 25 29 V54 A4 4 0 0 0 29 58 H71 A4 4 0 0 0 75 54 V29 A4 4 0 0 0 71 25 Z"
      />
      <path
        fill={`url(#${wallGrad})`}
        d="M25 16 H75 V29 A4 4 0 0 0 71 25 H29 A4 4 0 0 0 25 29 Z"
      />
      <path
        fillRule="evenodd"
        fill={`url(#${faceGrad})`}
        stroke="#fff7b8"
        strokeWidth="2.2"
        strokeLinejoin="round"
        d="M19 4 H81 A13 11 0 0 1 94 15 V49 A13 11 0 0 1 81 60 H19 A13 11 0 0 1 6 49 V15 A13 11 0 0 1 19 4 Z M29 16 A4 4 0 0 0 25 20 V44 A4 4 0 0 0 29 48 H71 A4 4 0 0 0 75 44 V20 A4 4 0 0 0 71 16 Z"
      />
    </svg>
    <b className="sa-fire"><b /><b /><b /></b>
  </span>;
}

function Steps({ level, gain }: Pick<Climb, 'level'> & { gain: number }) {
  return <div className="sa-steps" role="img" aria-label={`Level ${level} of ${SUMMIT}`}>
    {Array.from({ length: SUMMIT + 1 }, (_, i) =>
      <div className="sa-tread" key={i} data-state={i === level ? 'here' : i < level ? 'done' : 'ahead'}
        style={{ bottom: (i * 4) + '%' }}>
        {i === SUMMIT ? <Flag size={14} fill="currentColor" /> : i}
      </div>)}
    <span className="sa-traveller" style={{left: `${(level + .5) * 100 / (SUMMIT + 1)}%`, bottom: `${level * 4 + 33}%`}}>
      <span key={level} className={gain ? 'sa-jump' : ''}>
        <Counter style={{ left:'50%', top:'50%', width:'100%' }} />
      </span>
    </span>
  </div>;
}

function Power({ island, climb, powerUp }: Pick<Game,'island'|'climb'|'powerUp'>) {
  const Icon = { physics: Rocket, chemistry: Flame, biology: Orbit, optics: Sparkles }[island];
  const { title, detail } = POWERS[island];
  const canUse = climb.level > 0 && climb.power === 'ready';
  const active = climb.power === 'active';
  const badge = !climb.level ? 'Locked' : active ? 'Active' : canUse ? 'Activate' : 'Used';
  const notice = island === 'biology' && active
    ? (climb.charged ? 'Next correct identification gives two levels.' : 'Identify two structures to gain three levels.')
    : island === 'optics' && active && climb.missed
    ? 'Next puzzle restores the first-try bonus.' : detail;
  return <button className="sa-power" type="button" data-active={active}
    disabled={!canUse} aria-label={badge + ' ' + title + '. ' + notice} onClick={powerUp}>
    <Icon size={25} />
    <span><strong>{title}</strong>
      <small>{climb.power === 'spent' ? 'Double jump complete' : !climb.level ? 'Solve one puzzle to unlock' : notice}</small>
    </span>
    <b>{!climb.level ? <LockKeyhole size={16} /> : badge}</b>
  </button>;
}

interface StageProps {
  prompt: string;
  hint: string;
  controls: ReactNode;
  image: string;
  alt: string;
  children: ReactNode;
  sceneClassName?: string;
}

export function Stage({ prompt, hint, controls, image, alt, children, sceneClassName = '' }: StageProps) {
  const game = useContext(GameContext)!;
  const { climb, gain, message, next, island } = game;
  const [showHint, setShowHint] = useState(false);
  const solved = gain > 0;
  const won = climb.level === SUMMIT;
  const nextButton = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLElement>(null);
  useEffect(() => {
    if (solved) nextButton.current?.focus({ preventScroll: true });
    else question.current?.focus({ preventScroll: true });
  }, [solved, prompt]);
  return <main className="sa-stage" ref={question} tabIndex={-1} aria-label={prompt}
    data-power={climb.power === 'active' ? island : undefined}
    data-flame={island === 'chemistry' && climb.power === 'active'}>
    <div className="sa-window">
      <div className={`sa-scene ${sceneClassName}`}>
        <img draggable={false} src={image} className="sa-art" alt={alt} />
        {children}
      </div>
      <Steps level={climb.level} gain={gain} />
    </div>
    <section className="sa-console" aria-label="Puzzle">
      <div role="status" aria-live="polite" aria-atomic="true">
        {solved ? <>
          <div className="sa-label sa-success"><Check size={18} />{won ? 'Summit reached' : `+${gain} level${gain > 1 ? 's' : ''}`}</div>
          <h2 className="sa-prompt">{won ? 'Island complete!' : successTitles[island]}</h2>
          <p className="sa-explanation">{message}</p>
          <p className="sa-reward">{game.toast ?? `+${won ? REWARD_POINTS.MATCH_WIN : REWARD_POINTS.CORRECT_ANSWER} points`}</p>
        </> : <>
          <h2 className="sa-prompt">{prompt}</h2>
          {!!message && <p className="sa-feedback">{message}</p>}
        </>}
      </div>
      {solved ? <button ref={nextButton} className="sa-btn sa-primary sa-next" onClick={next}>
        {won ? 'Back to islands' : 'Next puzzle'} <ArrowRight size={19} />
      </button> : <>
        {controls}
        <button className="sa-hint" aria-expanded={showHint} onClick={() => setShowHint(s => !s)}>
          <Lightbulb size={17} />{showHint ? 'Hide hint' : 'Show hint'}
        </button>
        {showHint && <p className="sa-hint-copy">{hint}</p>}
      </>}
      {!won && <Power {...game} />}
    </section>
  </main>;
}
