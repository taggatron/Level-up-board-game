import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Minus, Plus } from 'lucide-react';
import { Stage, Counter, type LevelProps } from './Stage';
import launcher from './art/physics.webp';
import './physics.css';

// SI units. Resistance, when present, is the total opposing force on the rail.
export const PHYSICS = [
  {
    mass: 2, acceleration: 3, resistance: 0,
    prompt: 'A 2 kg counter needs an acceleration of 3 m/s². Set the resultant force to hit the target.',
    hint: 'Resultant force (N) = mass (kg) × acceleration (m/s²).',
    explanation: '2 kg × 3 m/s² = 6 N. That gives the counter just enough speed to land on the target.',
  },
  {
    mass: 0.5, acceleration: 8, resistance: 0,
    prompt: 'A lighter counter has a mass of 0.5 kg. What resultant force gives it 8 m/s²?',
    hint: 'Multiply the mass by the acceleration. Half a kilogram takes half the force of a kilogram.',
    explanation: '0.5 kg × 8 m/s² = 4 N. Halving the mass halves the force needed for the same acceleration.',
  },
  {
    mass: 0.75, acceleration: 12, resistance: 0,
    prompt: 'Accelerate a 750 g counter at 12 m/s². Set the resultant force in newtons.',
    hint: 'Divide grams by 1,000 to get kilograms, then use F = ma.',
    explanation: '750 g is 0.75 kg, so the force is 0.75 × 12 = 9 N.',
  },
  {
    mass: 2, acceleration: 4, resistance: 0,
    prompt: 'Launch a 2 kg counter from rest to 6 m/s in 1.5 s. What resultant force is needed?',
    hint: 'Find acceleration by dividing the change in speed by time. Multiply by mass.',
    explanation: '6 ÷ 1.5 = 4 m/s². Multiplying by 2 kg gives a resultant force of 8 N.',
  },
  {
    mass: 1, acceleration: 5, resistance: 2,
    prompt: 'A 2 N force opposes the push. Set the push needed to accelerate 1 kg at 5 m/s².',
    hint: 'Push minus opposing force gives the resultant force. The resultant must equal mass × acceleration.',
    explanation: 'The counter needs 5 N forwards overall. A 7 N push minus 2 N of resistance gives 5 N.',
  },
  {
    mass: 1.5, acceleration: 2, resistance: 0,
    prompt: 'A 3 kg counter needs 6 N. Halve its mass and keep the same acceleration. Set the new resultant force.',
    hint: 'At the same acceleration, force is directly proportional to mass.',
    explanation: 'Halving the mass from 3 kg to 1.5 kg halves the force from 6 N to 3 N.',
  },
  {
    mass: 0.25, acceleration: 20, resistance: 0,
    prompt: 'A 250 g counter must reach 6 m/s from rest in 0.3 s. Set the resultant force.',
    hint: 'Convert grams to kilograms. Find acceleration using 6 ÷ 0.3, then multiply by mass.',
    explanation: 'The mass is 0.25 kg and the acceleration is 20 m/s². The resultant force is 5 N.',
  },
  {
    mass: 1.5, acceleration: 4, resistance: 4,
    prompt: 'A 1.5 kg counter must reach 6 m/s from rest in 1.5 s against 4 N of resistance. Set the push.',
    hint: 'Find the acceleration, multiply by mass, then add the opposing force to get the push.',
    explanation: '6 ÷ 1.5 = 4 m/s². The resultant force is 1.5 × 4 = 6 N, so the push must be 6 + 4 = 10 N.',
  },
];

const W = 1672, H = 941;
const x0 = 600, y0 = 310, goalX = 1410, goalY = 195;
const dx = goalX - x0, rise = 620, gravityTerm = rise + goalY - y0;
const clamp = (n: number) => Math.min(10, Math.max(1, Math.round(n)));

// The rail starts from rest. By v² = 2as, the exit speed relative to a perfect
// shot is √(actual acceleration / required acceleration). Time is in units
// of a perfect shot's flight time. x is linear, y is ballistic, with no drag.
function trajectory(ratio: number) {
  const speed = Math.sqrt(Math.max(0, ratio));
  const vx = dx * speed, vy = rise * speed;
  const point = (t: number) => ({ x: x0 + vx * t, y: y0 - vy * t + gravityTerm * t * t });
  let end = 0;
  if (speed) {
    // Stop at the first riser, tread or frame edge the moving counter meets.
    end = Math.min((W + 60 - x0) / vx, (vy + Math.sqrt(vy * vy + 4 * gravityTerm * (H + 48 - y0))) / (2 * gravityTerm));
    for (const [left, top, bottom] of [[1210, goalY, 286], [1130, 286, 365], [1060, 365, 505]]) {
      const faceTime = (left - x0) / vx;
      const height = point(faceTime).y;
      if (height >= top && height <= bottom) end = Math.min(end, faceTime);
      const discriminant = vy * vy + 4 * gravityTerm * (top - y0);
      if (discriminant < 0) continue;
      const landing = (vy + Math.sqrt(discriminant)) / (2 * gravityTerm);
      if (landing >= faceTime) end = Math.min(end, landing);
    }
    const aboveFrame = vy * vy - 4 * gravityTerm * (y0 + 48);
    if (aboveFrame > 0) end = Math.min(end, (vy - Math.sqrt(aboveFrame)) / (2 * gravityTerm));
  }
  return (fraction: number) => {
    const t = end * fraction;
    const { x, y } = point(t);
    const path = `M${x0} ${y0} Q${(x + x0) / 2} ${y0 - vy * t / 2} ${x} ${y}`;
    return { x, y, path };
  };
}

function Flight({ ratio, busy, solved, reduced, finish }: {
  ratio: number | null; busy: boolean; solved: boolean; reduced: boolean; finish: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const done = useRef(finish);
  done.current = finish;
  useEffect(() => {
    if (!busy) return;
    const start = performance.now();
    let raf: number;
    function animate(now: number) {
      const elapsed = now - start;
      setProgress(reduced ? 1 : Math.min(1, elapsed / 880));
      if (reduced || elapsed >= 1050) done.current();
      else raf = requestAnimationFrame(animate);
    }
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [busy, reduced]);

  const arc = useMemo(() => trajectory(ratio ?? 0), [ratio]);
  const t = busy ? progress : solved ? 1 : 0;
  const { x, y } = arc(t);
  const tilt = -14 + 25 * Math.sin(Math.PI * t) + t * 11;
  return <>
    {ratio !== null && <svg className="sa-force-path" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path d={arc(busy ? progress : 1).path} stroke={busy || solved ? '#ffe57c' : '#ffb085'}
        fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray="1 32" opacity={busy || solved ? 1 : 0.6} />
    </svg>}
    <Counter style={{ left: `${100 * x / W}%`, top: `${100 * y / H}%`,
      transform: `translate(-50%, -50%) rotate(${tilt}deg) scale(${1 - t * 0.14})` }} />
  </>;
}

export function Physics({ index, solved, reduced, onSolve, onMiss, report }: LevelProps) {
  const question = PHYSICS[index];
  const { mass, acceleration, resistance } = question;
  const [force, setForce] = useState(1);
  const [shot, setShot] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ start: number; value: number; moved: boolean } | null>(null);
  const locked = busy || solved;
  const ratio = shot === null ? null : (shot - resistance) / (mass * acceleration);
  const launch = () => {
    if (locked) return;
    setShot(force);
    setBusy(true);
  };
  const finish = () => {
    setBusy(false);
    if (ratio === 1) onSolve(question.explanation);
    else if (ratio !== null && ratio <= 0) onMiss(`At ${shot} N the push could not overcome resistance. Increase it to get moving.`);
    else {
      const feedback = (ratio ?? 0) < 1 ? 'fell short. Increase' : 'went too far. Reduce';
      onMiss(`At ${shot} N the counter ${feedback} the ${resistance ? 'push' : 'force'}. ${question.hint}`);
    }
  };

  useEffect(() => {
    report({ prompt: question.prompt, force, unit: 'N', min: 1, max: 10, lastLaunch: shot,
      phase: busy ? 'flight' : solved ? 'landed' : 'aiming' });
  }, [report, question, force, shot, busy, solved]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || locked) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.matches('input, textarea, select, [contenteditable]')) return;
      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        setForce(value => clamp(value + (event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1)));
      } else if ((event.key === ' ' || event.key === 'Enter') && !target.closest('button, a') && !event.repeat) {
        event.preventDefault();
        launch();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [locked, force]);

  function turnDial(event: React.PointerEvent<HTMLDivElement>) {
    if (locked || !event.isPrimary) return;
    const dial = event.currentTarget;
    if (event.type === 'pointerdown') dial.setPointerCapture(event.pointerId);
    if (!dial.hasPointerCapture(event.pointerId)) return;
    const { left, bottom, width } = dial.getBoundingClientRect();
    const angle = Math.atan2(event.clientX - left - width / 2, Math.max(0, bottom - event.clientY)) * 180 / Math.PI;
    setForce(clamp(1 + (angle + 64) / 14));
  }

  function turnKnob(event: React.PointerEvent<HTMLDivElement>) {
    if (locked || !event.isPrimary) return;
    const position = event.clientX - event.clientY;
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { start: position, value: force, moved: false };
    } else if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
      const delta = Math.round((position - drag.current.start) / 12);
      if (delta !== 0) drag.current.moved = true;
      if (drag.current.moved) setForce(clamp(drag.current.value + delta));
      if (event.type === 'pointerup') {
        if (!drag.current.moved) setForce(force % 10 + 1);
        drag.current = null;
      }
    }
  }

  const controls = <div className="sa-force-controls">
    <div className="sa-force-adjust">
      <button type="button" className="sa-btn" disabled={locked || force === 1}
        aria-label="Decrease force by one newton" onClick={() => setForce(force - 1)}><Minus size={20} /></button>
      <input type="range" min="1" max="10" step="1" aria-label="Force in newtons" value={force}
        style={{ backgroundSize: `${(force - 1) * 100 / 9}% 6px, 100% 6px` }}
        aria-valuetext={`${force} N`} disabled={locked} onChange={e => setForce(e.target.valueAsNumber)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); } }} />
      <button type="button" className="sa-btn" disabled={locked || force === 10}
        aria-label="Increase force by one newton" onClick={() => setForce(force + 1)}><Plus size={20} /></button>
    </div>
    <button type="button" className="sa-btn sa-primary" onClick={launch} disabled={locked}>
      <ArrowUpRight size={21} /> {busy ? 'Launching' : 'Launch'} · {force} N
    </button>
  </div>;

  return <Stage image={launcher} alt="A spring launcher points across a gap towards a raised gold target."
    prompt={question.prompt} hint={question.hint} controls={controls}>
    <div className="sa-force-target" data-hit={solved} aria-hidden="true" />
    <svg className="sa-force-instrument" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        <linearGradient id="sa-brass-needle">
          <stop stopColor="#e38521" /><stop offset=".36" stopColor="#ffec94" />
          <stop offset=".44" stopColor="#e9981a" /><stop offset="1" stopColor="#a6420a" />
        </linearGradient>
      </defs>
      <g transform="translate(390 619)">
        <path className="sa-force-needle" d="M-14 0 L-3 -126 Q0 -140 3 -126 L14 0Z"
          style={{ transform: `rotate(${(force - 1) * 14 - 64}deg)`, transitionDuration: reduced ? '0ms' : '180ms' }}
          fill="url(#sa-brass-needle)" stroke="#832f09" strokeWidth="3"/>
        <circle r="15" fill="url(#sa-brass-needle)" stroke="#8e4609" strokeWidth="3"/>
      </g>
      <g transform="translate(245 706)">
        <path d="M0 -42V-24" stroke="#532300" strokeWidth="7" strokeLinecap="round" className="sa-force-needle"
          style={{ transform: `rotate(${(force - 1) * 28 - 126}deg)`, transitionDuration: reduced ? '0ms' : '180ms' }} />
      </g>
      <text x="395" y="711" textAnchor="middle" fill="#321900" fontFamily="var(--tt-font-body)"
        fontWeight="800" fontSize="52" transform="rotate(-3 395 692)">{force} N</text>
    </svg>
    <Flight key={busy ? 'firing' : 'ready'} ratio={ratio} busy={busy} solved={solved} reduced={reduced} finish={finish} />
    <div aria-hidden="true" className="sa-force-dial" onPointerDown={turnDial} onPointerMove={turnDial} />
    <div aria-hidden="true" className="sa-force-knob" onPointerDown={turnKnob} onPointerMove={turnKnob}
      onPointerUp={turnKnob} onPointerCancel={() => { drag.current = null; }} />
    <button type="button" className="sa-force-launch" tabIndex={-1} aria-label="Fire the launcher"
      onClick={launch} disabled={locked} />
  </Stage>;
}
