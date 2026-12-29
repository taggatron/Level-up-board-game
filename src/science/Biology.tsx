import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Scan } from 'lucide-react';
import { Counter, Stage, type LevelProps } from './Stage';
import microscope from './art/microscope.webp';
import cell from './art/cell.webp';
import './biology.css';

type Organelle = 'Nucleus' | 'Vacuole' | 'Chloroplast';
type Objective = 4 | 10 | 40;
type Specimen = {
  eyepiece: number;
  objective: Objective;
  target: Organelle;
  task: string;
  hint: string;
  explanation: string;
};

// Each lens combination occurs once. The cell is a navigable model, not a
// claim that these features would all be visible at the chosen magnification.
export const BIOLOGY: Specimen[] = [
  {
    eyepiece: 10, objective: 4, target: 'Chloroplast',
    task: 'Where does photosynthesis happen?',
    hint: 'Look for the green pigment that absorbs light.',
    explanation: 'Chloroplasts use light energy to make sugars from carbon dioxide and water.',
  },
  {
    eyepiece: 10, objective: 40, target: 'Nucleus',
    task: 'Which structure contains most of the cell’s DNA?',
    hint: 'Look for the rounded structure with a darker spot inside.',
    explanation: 'Most plant DNA is in chromosomes inside the nucleus. Chloroplasts have a little DNA too.',
  },
  {
    eyepiece: 5, objective: 10, target: 'Vacuole',
    task: 'Which structure contains cell sap?',
    hint: 'Look for a large fluid-filled space.',
    explanation: 'Cell sap is a solution of water, sugars and salts inside the large central vacuole.',
  },
  {
    eyepiece: 15, objective: 40, target: 'Vacuole',
    task: 'Which storage space swells as water enters the cell by osmosis?',
    hint: 'Look for the large compartment that helps the leaf stay firm.',
    explanation: 'As water enters the vacuole, pressure builds against the cell wall. This helps keep the leaf firm.',
  },
  {
    eyepiece: 10, objective: 10, target: 'Chloroplast',
    task: 'Which structure contains chlorophyll?',
    hint: 'Chlorophyll gives leaves their green colour.',
    explanation: 'Chlorophyll in chloroplasts absorbs light energy for photosynthesis.',
  },
  {
    eyepiece: 5, objective: 4, target: 'Nucleus',
    task: 'Which structure controls cell activities by switching genes on and off?',
    hint: 'Look for the structure that holds the cell’s chromosomes.',
    explanation: 'The nucleus controls which genes are active, helping to determine which proteins the cell makes.',
  },
  {
    eyepiece: 15, objective: 10, target: 'Nucleus',
    task: 'Find the structure that contains the nucleolus.',
    hint: 'Look for a dark round spot within a larger sphere.',
    explanation: 'The nucleolus is a region inside the nucleus where parts of ribosomes are assembled.',
  },
  {
    eyepiece: 5, objective: 40, target: 'Chloroplast',
    task: 'Where is oxygen released from water during photosynthesis?',
    hint: 'Find a structure containing stacks of green discs.',
    explanation: 'In chloroplasts, light energy is used to split water. This releases oxygen.',
  },
  {
    eyepiece: 15, objective: 4, target: 'Vacuole',
    task: 'Which cell sap reservoir shrinks as a leaf wilts?',
    hint: 'Look for the reservoir of cell sap in the middle of the cell.',
    explanation: 'When the central vacuole loses water, pressure against the cell wall falls and the leaf can wilt.',
  },
];

const organelleFacts: Record<Organelle, string> = {
  Nucleus: 'The nucleus holds most of the DNA and controls cell activities.',
  Vacuole: 'The vacuole holds cell sap and helps keep the cell firm.',
  Chloroplast: 'Chloroplasts absorb light for photosynthesis.',
};

const objectives: Objective[] = [4, 10, 40];

export function Biology(props: LevelProps) {
  const [inside, setInside] = useState(false);
  const enter = useCallback(() => setInside(true), []);
  return inside ? <Leaf {...props} /> : <Microscope {...props} enter={enter} />;
}

function Microscope({ index, reduced, onMiss, report, enter }: LevelProps & { enter: () => void }) {
  const { eyepiece, objective } = BIOLOGY[index];
  const required = eyepiece * objective;
  const prompt = `The eyepiece is ${eyepiece}×. Which objective gives ${required}× total magnification?`;
  const [lens, setLens] = useState<Objective | null>(null);
  const [zooming, setZooming] = useState(false);
  const blocked = zooming || !lens;

  useEffect(() => {
    report({ phase: zooming ? 'zoom' : 'microscope', prompt, eyepiece, required, objectives, lens });
  }, [report, prompt, eyepiece, required, lens, zooming]);

  useEffect(() => {
    if (!zooming) return;
    const timer = window.setTimeout(enter, reduced ? 0 : 850);
    return () => window.clearTimeout(timer);
  }, [zooming, reduced, enter]);

  function focus() {
    if (blocked) return;
    if (lens !== objective) {
      const total = eyepiece * lens;
      onMiss(`${eyepiece} × ${lens} gives ${total}× magnification. Try a ${total < required ? 'stronger' : 'weaker'} objective for ${required}×.`);
      return;
    }
    onMiss('');
    setZooming(true);
  }

  return (
    <Stage
      prompt={prompt}
      hint="Multiply the eyepiece power by the objective power. Divide the total by the eyepiece to find the missing power."
      image={microscope}
      alt="A microscope over a fern slide. Choose an objective, then focus on the yellow counter."
      sceneClassName={zooming && !reduced ? 'bio-zoom' : ''}
      controls={
        <div className="bio-lenses">
          <div role="group" aria-label="Objective lens">
            {objectives.map(power => (
              <button key={power} className="sa-btn" aria-pressed={lens === power}
                disabled={zooming} onClick={() => setLens(power)}>{power}×</button>
            ))}
          </div>
          <button className="sa-btn sa-primary" onClick={focus} disabled={blocked}>
            <Scan size={19} aria-hidden="true" /> {zooming ? `${required}× in focus` : 'Focus'}
          </button>
        </div>
      }
    >
      <img className="bio-preload" src={cell} alt="" />
      <div className="bio-optics" aria-hidden="true">
        <svg viewBox="0 0 100 56.28" preserveAspectRatio="none">
          <path d="M60 1.5 L68 6 H74 M46 21.3 L39 18 H28" />
          <circle cx="60" cy="1.5" r=".54" />
          <circle cx="46" cy="21.3" r=".54" />
        </svg>
        <span className="bio-tag bio-eye">Eyepiece · {eyepiece}×</span>
        <span className="bio-tag bio-objective">Objective · {lens ? `${lens}×` : '?'}</span>
        <span className="bio-gleam" />
      </div>
      <button className="bio-focus" aria-label="Focus with the microscope wheel"
        onClick={focus} disabled={blocked} />
    </Stage>
  );
}

type Point = { x: number; y: number };
type Spot = Point & { name: Organelle; rx: number; ry: number };
const start: Point = { x: 25, y: 74 };

// Coordinates are percentages of the illustration, measured from the top left.
// The first three stops also have labelled, keyboard-accessible destinations.
const spots: Spot[] = [
  { name: 'Nucleus', x: 26, y: 34, rx: 9, ry: 12 },
  { name: 'Chloroplast', x: 71, y: 31, rx: 8, ry: 10 },
  { name: 'Vacuole', x: 49, y: 53, rx: 20, ry: 25 },
  { name: 'Chloroplast', x: 16, y: 56, rx: 6, ry: 8 },
  { name: 'Chloroplast', x: 46, y: 21, rx: 6, ry: 6 },
  { name: 'Chloroplast', x: 82, y: 56, rx: 5, ry: 8 },
  { name: 'Chloroplast', x: 58, y: 82, rx: 8, ry: 7 },
];

const directions = {
  ArrowUp: { dx: 0, dy: -5, Icon: ArrowUp },
  ArrowLeft: { dx: -3, dy: 0, Icon: ArrowLeft },
  ArrowDown: { dx: 0, dy: 5, Icon: ArrowDown },
  ArrowRight: { dx: 3, dy: 0, Icon: ArrowRight },
};
type Direction = keyof typeof directions;

// Give taps the full footprint of each organelle. Key steering only registers
// nearer its centre, so the player can travel around the vacuole unimpeded.
function spotAt(point: Point, tap: boolean) {
  let nearest: Spot | undefined;
  let distance = tap ? 1.15 : .82;
  for (const spot of spots) {
    const rx = tap ? spot.rx : Math.min(spot.rx, 6);
    const ry = tap ? spot.ry : Math.min(spot.ry, 8);
    const separation = Math.hypot((spot.x - point.x) / rx, (spot.y - point.y) / ry);
    if (separation < distance) {
      nearest = spot;
      distance = separation;
    }
  }
  return nearest;
}

// Keep free movement inside the sloping sides of this illustrated cell wall.
function insideWall(point: Point) {
  const y = Math.max(19, Math.min(83, point.y));
  const left = 10 + Math.max(0, 44 - y) * .44 + Math.max(0, y - 66) * .48;
  const right = 85 - Math.max(0, 40 - y) * 1.15 - Math.max(0, y - 62) * .88;
  return { x: Math.max(left, Math.min(right, point.x)), y };
}

function Leaf({ index, reduced, solved, report, onSolve, onMiss }: LevelProps) {
  const { task, hint, target, explanation } = BIOLOGY[index];
  const [position, setPosition] = useState(start);
  const [headingTo, setHeadingTo] = useState<Spot>();
  const cursor = useRef(start);
  const previous = useRef<Spot | undefined>(undefined);
  const arrival = useRef<number | undefined>(undefined);
  const hold = useRef<number | undefined>(undefined);
  const stop = useCallback(() => window.clearInterval(hold.current), []);

  useEffect(() => {
    report({
      phase: solved ? 'found' : 'cell', prompt: task, counter: position, movingTo: headingTo?.name, spots,
      coordinates: 'Percentages from top left, right +x, down +y',
    });
  }, [report, solved, task, position, headingTo]);

  useEffect(() => {
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('blur', stop);
      window.clearTimeout(arrival.current);
      stop();
    };
  }, [stop]);

  const move = useCallback((point: Point, destination?: Spot) => {
    if (solved || arrival.current !== undefined) return;
    const next = destination ?? insideWall(point);
    cursor.current = { x: next.x, y: next.y };
    setPosition(cursor.current);
    const same = previous.current === destination;
    previous.current = destination;
    if (!destination || same) return;
    stop();
    setHeadingTo(destination);
    arrival.current = window.setTimeout(() => {
      arrival.current = undefined;
      setHeadingTo(undefined);
      if (destination.name === target) onSolve(explanation);
      else onMiss(`${organelleFacts[destination.name]} Try another structure.`);
    }, reduced ? 0 : 340);
  }, [solved, reduced, target, explanation, onSolve, onMiss, stop]);

  function steer(direction: Direction) {
    const { dx, dy } = directions[direction];
    const next = insideWall({ x: cursor.current.x + dx, y: cursor.current.y + dy });
    const spot = spotAt(next, false);
    move(next, spot === previous.current ? undefined : spot);
  }

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented || solved ||
          !Object.hasOwn(directions, event.key) || document.querySelector('[aria-modal="true"]')) return;
      if ((event.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable=true]')) return;
      event.preventDefault();
      steer(event.key as Direction);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const disabled = solved || Boolean(headingTo);
  return (
    <Stage
      prompt={task}
      hint={hint}
      image={cell}
      alt="A model leaf cell viewed through the eyepiece. The nucleus is upper left, a large vacuole fills the centre and several chloroplasts surround it."
      sceneClassName={reduced ? '' : 'bio-reveal'}
      controls={
        <div className="bio-drive">
          <div className="bio-pad" role="group" aria-label="Steer the counter">
            {(Object.keys(directions) as Direction[]).map(direction => {
              const { Icon } = directions[direction];
              return (
                <button className="sa-btn" key={direction} disabled={disabled}
                  aria-label={`Move ${direction.slice(5).toLowerCase()}`}
                  onClick={event => { if (event.detail === 0) steer(direction); }}
                  onPointerDown={event => {
                    if (!event.isPrimary || event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    stop();
                    steer(direction);
                    if (arrival.current === undefined) hold.current = window.setInterval(() => steer(direction), 92);
                  }}
                  onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
                  <Icon size={21} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <p>Tap a structure in the cell model or use the arrow keys.</p>
        </div>
      }
    >
      <div className="bio-water" aria-hidden="true" onClick={event => {
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        const point = { x: (event.clientX - left) / width * 100, y: (event.clientY - top) / height * 100 };
        const spot = spotAt(point, true);
        if (spot) move(spot, spot);
        else if (point.x >= 11 && point.x <= 86 && point.y >= 19 && point.y <= 83) move(point);
      }} />
      <svg className="bio-leaders" viewBox="0 0 100 56.28" preserveAspectRatio="none" aria-hidden="true">
        <path d="M15 7 L24 17 M80 7 L72 16 M60 36 L52 29" />
        <circle cx="24" cy="17" r=".6" />
        <circle cx="72" cy="16" r=".6" />
        <circle cx="52" cy="29" r=".6" />
      </svg>
      {spots.slice(0, 3).map(spot => (
        <button className={`bio-marker bio-${spot.name}`} key={spot.name} disabled={disabled}
          onClick={() => move(spot, spot)}>
          <span className="bio-tag">{spot.name}</span>
        </button>
      ))}
      <div className="bio-token" style={{
        left: `${position.x}%`, top: `${position.y}%`, transitionDuration: reduced ? '0ms' : headingTo ? '330ms' : '90ms',
      }}>
        <Counter style={{ left: '50%', top: '50%', width: '100%' }} />
      </div>
    </Stage>
  );
}
