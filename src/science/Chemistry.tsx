import { useCallback, useEffect, useRef, useState } from 'react';
import { Stage, Counter, type LevelProps } from './Stage';
import chemistry from './art/chemistry.webp';
import './chemistry.css';

// Travel is the fraction of the piston stroke reached in this simulation.
// For the rate challenge it illustrates relative progress over the same time.
function jar(label: string, feedback: string, travel = 0) {
  return { label, feedback, travel };
}

export const CHEMISTRY = [
  {
    liquid: 'Vinegar',
    prompt: 'Which powder will fizz in vinegar and make CO₂ to raise the lift?',
    hint: 'Vinegar contains an acid. Look for a carbonate or a bicarbonate.',
    jars: [
      jar('Table salt', 'Table salt dissolves in vinegar without releasing gas. Look for a bicarbonate.'),
      jar('Bicarbonate of soda', 'The acid in vinegar reacts with bicarbonate to make a salt, water and CO₂. The gas pushes up the piston.', 1),
      jar('Sugar', 'Sugar dissolves, but no gas forms. Which powder reacts with an acid?'),
    ],
  },
  {
    liquid: 'Lemon juice',
    prompt: 'Which calcium compound releases carbon dioxide in lemon juice?',
    hint: 'Lemon juice is acidic. A carbonate reacts with an acid to make a salt, water and a gas.',
    jars: [
      jar('Calcium carbonate', 'Calcium carbonate reacts with citric acid in the juice. The CO₂ bubbles can push up the piston.', 1),
      jar('Calcium chloride', 'Calcium chloride can dissolve in the juice. It contains no carbonate to release CO₂.'),
      jar('Calcium sulfate', 'Calcium sulfate is only slightly soluble. The sulfate cannot supply carbon for CO₂.'),
    ],
  },
  {
    liquid: 'Bicarbonate solution',
    prompt: 'The tube already contains bicarbonate. Which powder supplies the missing reactant for CO₂?',
    hint: 'Dissolved bicarbonate releases CO₂ when it reacts with an acid.',
    jars: [
      jar('Sugar', 'Dissolving sugar adds no acid. The bicarbonate needs an acidic partner.'),
      jar('Washing soda', 'Washing soda is alkaline. Adding more alkali will not trigger the acid–bicarbonate reaction.'),
      jar('Citric acid', 'Citric acid reacts with bicarbonate in the solution. The resulting carbon dioxide drives the lift.', 1),
    ],
  },
  {
    liquid: 'Vinegar',
    prompt: 'The jars all contain sodium salts. Which formula tells you the salt will release CO₂ in vinegar?',
    hint: 'Look for the carbonate group, CO₃. The Na at the start represents sodium.',
    jars: [
      jar('NaCl', 'NaCl is sodium chloride. There is no carbon in the chloride ion to form CO₂.'),
      jar('Na₂CO₃', 'Na₂CO₃ is sodium carbonate. Its carbonate ions react with acid in the vinegar, releasing CO₂.', 1),
      jar('Na₂SO₄', 'SO₄ is the sulfate group. Sulfate contains sulfur and oxygen, with no carbon.'),
    ],
  },
  {
    liquid: 'Vinegar',
    prompt: 'Equal masses of marble react with excess vinegar. Which sample raises the piston fastest?',
    hint: 'More exposed surface gives the acid more places to react at once.',
    jars: [
      jar('Fine powder', 'Powder has the most exposed surface, so it produces CO₂ fastest. Equal masses give the same final gas volume.', 1),
      jar('Small chips', 'The chips fizz and would eventually fill the lift. An even larger surface area would release gas faster.', 0.56),
      jar('One lump', 'Only the outer surface of the lump meets the acid. Breaking it up increases the reaction rate.', 0.2),
    ],
  },
  {
    liquid: 'Excess acid',
    prompt: 'Each gram of calcium carbonate gives 240 cm³ of CO₂. Which mass fills a 480 cm³ lift?',
    hint: 'The acid is in excess. Divide the gas volume needed by the volume produced per gram.',
    jars: [
      jar('0.5 g', 'Half a gram produces 120 cm³, just a quarter of the gas needed.', 0.25),
      jar('1 g', 'One gram produces 240 cm³, half of the required volume. The acid can react with more carbonate.', 0.5),
      jar('2 g', '480 ÷ 240 = 2 g. With excess acid, doubling the mass of calcium carbonate doubles the volume of CO₂.', 1),
    ],
  },
  {
    liquid: 'Vinegar',
    prompt: 'Which ion in a dissolved salt reacts with hydrogen ions to form water and CO₂?',
    hint: 'Find an ion containing both carbon and oxygen. The superscript shows its charge.',
    jars: [
      jar('NO₃⁻', 'This is nitrate. It contains nitrogen and oxygen, so it cannot supply the carbon in CO₂.'),
      jar('SO₄²⁻', 'This is sulfate. The charge matches carbonate, but sulfur cannot supply the carbon in CO₂.'),
      jar('CO₃²⁻', 'Carbonate ions combine with hydrogen ions. CO₃²⁻ + 2H⁺ → H₂O + CO₂.', 1),
    ],
  },
  {
    liquid: 'Excess acid',
    prompt: 'Each 4 g mix contains calcium carbonate and sand. The lift needs 3 g of carbonate. Which mix works?',
    hint: 'Only the carbonate reacts here. Multiply 4 g by the fraction of carbonate in each jar.',
    jars: [
      jar('75% carbonate', '75% of 4 g is 3 g of calcium carbonate. The remaining 1 g of sand produces no gas.', 1),
      jar('50% carbonate', 'Half of 4 g is only 2 g of carbonate. The sand contributes mass but no gas.', 2 / 3),
      jar('25% carbonate', 'A quarter of 4 g is 1 g of carbonate. Only this part can react to make CO₂.', 1 / 3),
    ],
  },
].map(question => ({
  ...question,
  answer: question.jars.findIndex(option => option.travel === 1),
  explanation: question.jars.find(option => option.travel === 1)!.feedback,
}));

export function Chemistry({ index, solved, reduced, onSolve, onMiss, report }: LevelProps) {
  const question = CHEMISTRY[index];
  const [selection, setSelection] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  const dose = selection === null ? null : question.jars[selection];
  const locked = selection !== null || solved;

  const dispense = useCallback((slot: number) => {
    if (locked || timer.current !== null) return;
    const chosen = question.jars[slot];
    setSelection(slot);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (slot === question.answer) {
        onSolve(chosen.feedback);
      } else {
        setSelection(null);
        onMiss(chosen.feedback);
      }
    }, reduced ? 80 : chosen.travel ? 1460 : 1050);
  }, [locked, onMiss, onSolve, question, reduced]);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (locked || event.repeat || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      if ((event.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable=true]')) return;
      if (/^[123]$/.test(event.key)) {
        event.preventDefault();
        dispense(Number(event.key) - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispense, locked]);

  useEffect(() => {
    report({
      liquid: question.liquid,
      jars: question.jars.map(option => option.label),
      selected: dose?.label ?? null,
      phase: solved ? 'raised' : dose ? 'dispensing' : 'choose a jar',
      keys: '1, 2 or 3 from left to right',
    });
  }, [question, dose, solved, report]);

  return (
    <Stage
      image={chemistry}
      alt="A test tube feeds gas along a curved pipe to the piston beneath your yellow counter."
      prompt={question.prompt}
      hint={question.hint}
      controls={
        <div className="chem-controls">
          <p>In the tube <strong>{question.liquid}</strong></p>
          <div role="group" aria-label="Add one jar">
            {question.jars.map((option, slot) => (
              <button
                key={slot}
                type="button"
                className="sa-btn chem-control"
                aria-keyshortcuts={String(slot + 1)}
                disabled={locked}
                data-selected={slot === selection}
                onClick={() => dispense(slot)}
              >
                <span>{slot + 1}</span>
                {option.label}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <div className="chem-rig" data-active={!!dose} data-reduced={reduced}>
        <span className="chem-liquid" data-long={question.liquid.length > 12} aria-hidden="true">
          {question.liquid}
        </span>
        <span className="chem-plate" aria-hidden="true">CO₂ LIFT</span>
        {selection !== null && dose && !reduced && !solved && (
          <Reaction slot={selection} fizz={dose.travel > 0} />
        )}
        <Lift travel={solved ? 1 : dose?.travel ?? 0} />
        {question.jars.map((option, slot) => (
          <button
            key={slot}
            type="button"
            tabIndex={-1}
            aria-label={`Dispense ${option.label}`}
            disabled={locked}
            className="chem-jar"
            style={{ left: `${JAR_X[slot] / WIDTH * 100}%` }}
            data-selected={slot === selection}
            data-long={option.label.length > 11}
            onClick={() => dispense(slot)}
          >
            <span>{slot + 1}</span>
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </Stage>
  );
}

// The motion paths are in the same coordinate system as the apparatus art.
const WIDTH = 1672;
const HEIGHT = 941;
const JAR_X = [583, 766, 950];
const CAP_Y = 448;
const TUBE_X = 358;
const FUNNEL_Y = 25;
const LIQUID_Y = 426;
const PIPE = 'M399 121 C421 59 583 66 600 182 S617 376 750 376 H992 Q1085 376 1085 507 V529 Q1085 562 1135 562';

function Reaction({ slot, fizz }: { slot: number; fizz: boolean }) {
  const jarX = JAR_X[slot];
  const powder = `M${jarX} ${CAP_Y} C${jarX} 15 ${TUBE_X} -10 ${TUBE_X} ${FUNNEL_Y + 32}`;
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="chem-reaction" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => {
        const offset = (i * 17) % 48 - 24;
        return (
          <g key={i}>
            <circle r={12 - i} fill="#fffadf" stroke="#ffcc56" strokeWidth="3" opacity="0">
              <animateMotion path={powder} begin={`${i * 0.018}s`} dur=".3s" />
              <animate attributeName="opacity" values="0;1;1;1;0" begin={`${i * 0.018}s`} dur=".3s" />
            </circle>
            <circle cx={TUBE_X + offset} r={6} fill="white" opacity="0">
              <animate attributeName="cy" from={193} to={LIQUID_Y + 96} begin={`${0.29 + i * 0.02}s`} dur=".23s" />
              <animate attributeName="opacity" values="0;1;1;0" begin={`${0.29 + i * 0.02}s`} dur=".23s" />
            </circle>
          </g>
        );
      })}
      {fizz && (
        <>
          <ellipse cx={TUBE_X} cy={LIQUID_Y} rx="58" ry="13" fill="#ffffdf" opacity="0">
            <animate attributeName="opacity" values="0;1;.35;1;0" begin=".45s" dur=".74s" />
          </ellipse>
          {Array.from({ length: 19 }, (_, i) => {
            const x = TUBE_X + 38 * Math.sin(i * 17);
            const begin = `${0.45 + i * 0.03}s`;
            return (
              <circle key={i} cx={x} r={4 + i % 7} fill="#fff5ca" fillOpacity=".4" stroke="white" strokeWidth="2" opacity="0">
                <animate attributeName="cy" from={LIQUID_Y + 120} to={LIQUID_Y - 20} begin={begin} dur=".35s" />
                <animate attributeName="opacity" values="0;1;1;1;0" begin={begin} dur=".35s" />
              </circle>
            );
          })}
          <path d={PIPE} fill="none" stroke="#ffdd80" strokeWidth="24" strokeLinecap="round"
            pathLength={100} strokeDasharray="30 102" opacity="0">
            <animate attributeName="stroke-dashoffset" from="30" to="-101" begin=".5s" dur=".55s" />
            <animate attributeName="opacity" values="0;.8;.9;.9;0" begin=".5s" dur=".55s" />
          </path>
          {[0, 1, 2, 3].map(i => (
            <circle key={i} r={9 - i} fill="#ffffdf" stroke="white" strokeWidth="2" opacity="0">
              <animateMotion path={PIPE} begin={`${0.54 + i * 0.05}s`} dur=".42s" />
              <animate attributeName="opacity" values="0;1;1;1;0" begin={`${0.54 + i * 0.05}s`} dur=".42s" />
            </circle>
          ))}
        </>
      )}
    </svg>
  );
}

function Lift({ travel }: { travel: number }) {
  const rise = travel * 18;
  return (
    <div className="chem-lift" aria-hidden="true">
      <svg className="chem-rise" viewBox="0 0 46 40" fill="none">
        <path d="M4 19L23 5l19 14M4 35l19-14 19 14" stroke="#ffcb55" strokeWidth="7" strokeLinejoin="round" />
      </svg>
      <div className="chem-stem" style={{ height: `${rise + 5.8}%` }} />
      <div className="chem-moving" style={{ bottom: `${rise}%` }}>
        <div className="chem-platform" />
        <Counter style={{ left: '75.4%', top: '46.6%', width: '6.8%' }} />
      </div>
    </div>
  );
}
