import { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Sun } from 'lucide-react';
import { Counter, Stage, type LevelProps } from './Stage';
import beacon from './art/beacon.webp';
import './optics.css';

export const OPTICS = [
  {
    answer: 36, start: 26,
    prompt: 'The beacon needs a reflected ray at 36° to the normal. Set the angle of incidence.',
    hint: 'The dashed normal is perpendicular to the mirror. Both rays make equal angles with it.',
    explanation: 'The angle of incidence equals the angle of reflection. Both are 36° from the normal.',
  },
  {
    answer: 42, start: 30,
    prompt: 'The reflected ray must make 48° with the mirror surface. Set the angle of incidence from the normal.',
    hint: 'The normal makes 90° with the surface. Subtract the given angle from 90°.',
    explanation: '90° − 48° = 42° from the normal. The incoming ray must also make an angle of 42° with it.',
  },
  {
    answer: 28, start: 40,
    prompt: 'The two rays must form a 56° V at the mirror. Set the angle of incidence.',
    hint: 'The normal divides the V into two equal angles.',
    explanation: 'The 56° between the rays is twice the angle of incidence. Each angle is 28°.',
  },
  {
    answer: 48, start: 38,
    prompt: 'At 38° incidence the beam is 20° too high. Increase the angle of incidence to reach the beacon.',
    hint: 'With a fixed incoming ray, turning a mirror by 1° turns the reflected ray by 2°.',
    explanation: 'Turning the mirror clockwise by 10° lowers the beam by 20°. The new setting is 38° + 10° = 48°.',
  },
  {
    answer: 32, start: 40,
    prompt: 'At 40° incidence the beam is 16° too low. What new setting will lift it onto the beacon?',
    hint: 'Reduce the angle of incidence. Each degree of mirror rotation turns the beam through two degrees.',
    explanation: 'Rotate the mirror back by 16° ÷ 2 = 8°. The new angle of incidence is 40° − 8° = 32°.',
  },
  {
    answer: 46, start: 34,
    prompt: 'The ray from the lamp must meet the mirror at 44° to its surface. What is the angle of incidence?',
    hint: 'An angle measured to the surface and an angle measured to the normal add up to a right angle.',
    explanation: 'The angle of incidence is measured from the normal. Its value is 90° − 44° = 46°.',
  },
  {
    answer: 24, start: 36,
    prompt: 'The light must change direction by 132° from its straight path. Set the angle of incidence.',
    hint: 'Subtract the change of direction from 180° to get the angle between the two rays. Then halve it.',
    explanation: 'The angle between the rays is 180° − 132° = 48°. The normal splits that into two angles of 24°.',
  },
  {
    answer: 52, start: 42,
    prompt: 'The angle between the two rays must grow from 84° to 104°. Set the final angle of incidence.',
    hint: 'The normal bisects the angle between the two rays. Use the final angle.',
    explanation: 'The rays start at 42° each and finish at 104° ÷ 2 = 52° each. The mirror turns through 10°.',
  },
];

// Angles increase clockwise in the artwork's coordinate system.
const mirror = { x: 375, y: 411 };
const lens = { x: 1303, y: 212 };
const rad = Math.PI / 180;
const targetDirection = Math.atan2(lens.y - mirror.y, lens.x - mirror.x) / rad;
const clamp = (value: number) => Math.max(20, Math.min(55, Math.round(value)));
function point(degrees: number, distance: number) {
  return {
    x: mirror.x + distance * Math.cos(degrees * rad),
    y: mirror.y + distance * Math.sin(degrees * rad),
  };
}
const xy = (p: typeof mirror) => `${p.x} ${p.y}`;

function Bridge() {
  return <g transform="translate(657 568) rotate(-14)">
    <g className="sa-optics-bridge">
      <rect x="0" y="-30" width="531" height="76" rx="12" fill="#85421b" />
      <rect x="0" y="-36" width="531" height="68" rx="10" fill="url(#sa-glass)" stroke="url(#sa-metal)" strokeWidth="9" />
      {Array.from({ length: 11 }, (_, i) => <g key={i} transform={`translate(${16 + i * 50} 0)`}>
        <path d="M0 -31V27" stroke="#064441" opacity=".7" strokeWidth="4"/>
        <path d="M4 -31V27" stroke="#e9fffd" opacity=".8" strokeWidth="3"/>
        <circle cy="33" r="5" fill="url(#sa-metal)" />
      </g>)}
      <path d="M8 29H521 M8 -37H521" stroke="#fff3a3" strokeWidth="3" />
    </g>
  </g>;
}

function OpticsScene({ angle, answer, fired, hit }: { angle: number; answer: number; fired: boolean; hit: boolean }) {
  // The lamp feeds a movable glass relay. Its position sets the incident ray
  // for each puzzle. Reflect that ray across the mirror normal.
  const source = targetDirection - 2 * answer;
  const normal = source + angle;
  const outgoing = 2 * normal - source;
  const relay = point(source, 151);
  const guide = point(normal, 215);
  const toTower = (1260 - mirror.x) / Math.cos(outgoing * rad);
  const toEdge = (outgoing < 0 ? -mirror.y : 941 - mirror.y) / Math.sin(outgoing * rad);
  const end = !fired ? point(outgoing, 166) : hit ? lens : point(outgoing, Math.min(toTower, toEdge));
  const toMirror = `M390 208 L${xy(relay)} L${xy(mirror)}`;
  const fromMirror = `M${xy(mirror)} L${xy(end)}`;
  const arc = `M${xy(point(source, 83))} A83 83 0 0 1 ${xy(point(outgoing, 83))}`;
  return <svg className="sa-optics-art" viewBox="0 0 1672 941" aria-hidden="true">
    <defs>
      <linearGradient id="sa-glass" x2="0" y2="1">
        <stop stopColor="#e7ffff"/><stop offset=".3" stopColor="#56ede0"/>
        <stop offset=".76" stopColor="#157d86"/><stop offset="1" stopColor="#acf6ef"/>
      </linearGradient>
      <linearGradient id="sa-metal" x2="0" y2="1">
        <stop stopColor="#fff9dd"/><stop offset=".25" stopColor="#e6a037"/>
        <stop offset=".48" stopColor="#ffdb70"/><stop offset=".8" stopColor="#a75b1c"/><stop offset="1" stopColor="#612a0b"/>
      </linearGradient>
      <radialGradient id="sa-beam-glow">
        <stop stopColor="white"/><stop offset=".2" stopColor="#fffbc3"/>
        <stop offset=".44" stopColor="#ffbc25" stopOpacity=".88"/><stop offset="1" stopColor="#ff8b00" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="sa-sweep">
        <stop stopColor="#ffeb8b" stopOpacity=".86"/><stop offset="1" stopColor="#fff3cb" stopOpacity=".08"/>
      </linearGradient>
    </defs>
    {hit && <Bridge />}
    <g transform={`translate(${xy(mirror)})`}>
      <rect x="-12" y="0" width="24" height="54" fill="url(#sa-metal)" stroke="#70350e" strokeWidth="3" />
      <g transform={`rotate(${normal + 90})`}>
        <rect x="-113" y="-5" width="226" height="34" rx="13" fill="url(#sa-metal)" stroke="#69360d" strokeWidth="4"/>
        <rect x="-111" y="-7" width="222" height="19" rx="8" fill="url(#sa-glass)" stroke="#ffebb0" strokeWidth="3" />
        <path d="M-103 -3H103" stroke="white" strokeWidth="4" />
        <circle cy="21" r="12" fill="url(#sa-metal)" stroke="#64380b" strokeWidth="3"/>
      </g>
    </g>
    <path d={arc} stroke="#fff9da" strokeWidth="4" fill="none" opacity=".82"/>
    <path d={`M${xy(mirror)}L${xy(guide)}`} stroke="#88fff6" strokeDasharray="12 10" strokeWidth="5" />
    <text x={Math.max(459, guide.x + 12)} y={Math.max(229, guide.y + 10)} fontSize="38" fontWeight="700"
      fill="#b7fff7" stroke="#082234" strokeWidth="8" strokeLinejoin="round" paintOrder="stroke">Normal</text>
    {[toMirror, fromMirror].map((path, i) => <g key={i} strokeLinecap="round" fill="none">
      <path d={path} stroke="#ff6b02" strokeWidth="27" opacity=".24"/>
      <path d={path} stroke="#ffac2c" strokeWidth="14" opacity=".74"/>
      <path d={path} stroke="#fff8ae" strokeWidth="7"/>
      <path d={path} stroke="white" strokeWidth="3"/>
    </g>)}
    <circle cx={relay.x} cy={relay.y} r="25" stroke="#724720" strokeWidth="3" fill="url(#sa-metal)"/>
    <circle cx={relay.x} cy={relay.y} r="18" fill="url(#sa-glass)" stroke="#fff7bc" strokeWidth="3"/>
    <circle cx={relay.x} cy={relay.y} r="15" fill="url(#sa-beam-glow)" />
    <circle cx={mirror.x} cy={mirror.y} r="40" fill="url(#sa-beam-glow)" />
    <circle cx={end.x} cy={end.y} r={fired ? 50 : 19} fill="url(#sa-beam-glow)" />
    <g transform={`translate(${xy(lens)})`}>
      <ellipse rx="21" ry="25" stroke="#a6fffc" strokeWidth="4" fill="#31e2cc22" />
      {hit && <g className="sa-optics-light">
        <path d="M0 -28 L380 -150 V110 L0 28Z" fill="url(#sa-sweep)" />
        <circle r="137" fill="url(#sa-beam-glow)"/>
        <path d="M-110 0H110M0 -70V70" stroke="white" strokeWidth="6"/>
      </g>}
    </g>
  </svg>;
}

export function Optics({ index, solved, reduced, onSolve, onMiss, report }: LevelProps) {
  const question = OPTICS[index];
  const [angle, setAngle] = useState(question.start);
  const [attempt, setAttempt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const drag = useRef<{ start: number; value: number; moved: boolean } | null>(null);
  const locked = solved || busy;
  const hit = solved || attempt === question.answer;
  const adjust = (value: number) => {
    if (locked) return;
    setAngle(clamp(value));
    setAttempt(null);
  };

  function reflect() {
    if (locked) return;
    setAttempt(angle);
    setBusy(true);
    const error = angle - question.answer;
    // The player sees the beam immediately. Commit a miss even if they reset
    // or leave the island before the animation has finished.
    if (error) onMiss(error > 0
      ? `At ${angle}° the beam was too low. Decrease the angle of incidence to lift it.`
      : `At ${angle}° the beam was too high. Increase the angle of incidence to lower it.`);
    timer.current = window.setTimeout(() => {
      setBusy(false);
      if (!error) onSolve(question.explanation);
    }, reduced ? 0 : error ? 560 : 1350);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    report({ prompt: question.prompt, angle, unit: 'degrees', min: 20, max: 55,
      phase: hit ? 'lit' : busy ? 'reflecting' : attempt !== null ? 'miss' : 'aiming' });
  }, [report, question, angle, attempt, hit, busy]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (locked || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const el = event.target;
      if (!(el instanceof HTMLElement) || el.matches('input, textarea, select, [contenteditable]')) return;
      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        adjust(angle + (event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1));
      } else if (!event.repeat && (event.key === 'Enter' || event.key === ' ') && !el.closest('button, a')) {
        event.preventDefault();
        reflect();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [locked, angle, question]);

  function rotate(event: React.PointerEvent<HTMLDivElement>) {
    if (locked || !event.isPrimary) return;
    const position = event.clientX + event.clientY;
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { start: position, value: angle, moved: false };
    } else if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
      const delta = Math.round((position - drag.current.start) / 5);
      if (delta !== 0) drag.current.moved = true;
      if (drag.current.moved) adjust(drag.current.value + delta);
      if (event.type === 'pointerup') {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (!drag.current.moved) adjust(angle + (event.clientX > bounds.left + bounds.width / 2 ? 1 : -1));
        drag.current = null;
      }
    }
  }

  const controls = <div className="sa-optics-controls">
    <div className="sa-optics-angle">
      <button type="button" className="sa-btn" disabled={locked || angle === 20}
        aria-label="Decrease incidence by one degree" onClick={() => adjust(angle - 1)}><RotateCcw size={19}/></button>
      <input type="range" min="20" max="55" step="1" value={angle} disabled={locked}
        aria-label="Angle of incidence in degrees" aria-valuetext={`${angle} degrees`}
        onChange={e => adjust(e.target.valueAsNumber)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); reflect(); } }} />
      <button type="button" className="sa-btn" disabled={locked || angle === 55}
        aria-label="Increase incidence by one degree" onClick={() => adjust(angle + 1)}><RotateCw size={19}/></button>
    </div>
    <button type="button" className="sa-btn sa-primary" disabled={locked} onClick={reflect}>
      <Sun size={20} /> Reflect · {angle}°
    </button>
  </div>;
  return <Stage image={beacon} alt="A lamp shines through a glass relay onto a rotating mirror opposite a lighthouse."
    prompt={question.prompt} hint={question.hint} controls={controls}>
    <OpticsScene angle={angle} answer={question.answer} hit={hit} fired={attempt !== null || hit} />
    <Counter style={{
      left: hit ? '70.5%' : '34.2%', top: hit ? '43.6%' : '56.5%',
      transition: hit && !reduced ? 'left .66s ease-in-out .6s, top .66s ease-in-out .6s' : 'none',
    }} />
    <div className="sa-optics-grip" aria-hidden="true" onPointerDown={rotate} onPointerMove={rotate}
      onPointerUp={rotate} onPointerCancel={() => { drag.current = null; }} />
  </Stage>;
}
