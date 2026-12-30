import type { Island } from '../ascent';

export type Challenge = {
  title: string;
  prompt: string;
  hint: string;
  explanation: string;
  answer: number;
  choices?: string[];
  preview?: number[];
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  initial?: number;
  action: string;
  evidence?: string;
  wrong?: string[];
};

type Brief = Pick<Challenge, 'title' | 'prompt' | 'evidence' | 'hint' | 'action'>;
type Option = [label: string, feedback: string, preview?: number];

// Keep each observation on the instrument so a boost can skip a tier without
// taking away information needed for the next calculation.
function dial(card: Brief, answer: number, unit: string, max: number, explanation: string): Challenge {
  const middle = Math.floor(max / 2);
  const initial = middle === answer ? Math.floor(max / 4) : middle;
  return { ...card, answer, unit, max, min: 0, step: 1, initial, explanation };
}

// Rotate the correct choice and its feedback together for each trial.
function pick(card: Brief, trial: number, correct: Option, a: Option, b: Option): Challenge {
  const options = [a, b];
  const answer = trial % 3;
  options.splice(answer, 0, correct);
  return {
    ...card, answer, choices: options.map(([label]) => label),
    preview: options.map(([, , preview], i) => preview ?? i / (options.length - 1)),
    explanation: correct[1], wrong: options.map(([, feedback]) => feedback),
  };
}

function physics(trial: number): Challenge[] {
  const [mass, acceleration, flight, anchor, clearance, stiffness, rise] = [
    [2, 3, 2, 10, 3, 10, 3],
    [3, 4, 1, 12, 2, 30, 3],
    [2, 5, 2, 13, 5, 5, 5],
  ][trial];
  const push = mass * acceleration;
  const speed = acceleration; // Launch from rest for one second.
  const gap = speed * flight;
  const length = anchor - clearance;
  const weight = mass * 10;
  const extension = weight / stiffness;
  const energy = stiffness * extension ** 2 / 2;
  const work = weight * rise;

  return [
    dial({
      title: 'Launch rail', action: 'Launch',
      evidence: `Counter mass ${mass} kg · Starts at rest · 1 s push on a frictionless rail`,
      prompt: `Set the force for a horizontal acceleration of ${acceleration} m/s².`,
      hint: 'Multiply mass by acceleration to get the resultant force.',
    }, push, 'N', 16, `F = ma = ${mass} × ${acceleration} = ${push} N. After 1 s the counter leaves at ${speed} m/s.`),
    dial({
      title: 'Flight gate', action: 'Place gate',
      evidence: `Horizontal speed ${speed} m/s · Flight time ${flight} s · No air resistance`,
      prompt: 'How far horizontally from the rail should the catch gate sit?',
      hint: 'Gravity changes vertical speed. Horizontal distance is horizontal speed times time.',
    }, gap, 'm', 14, `The counter travels ${speed} × ${flight} = ${gap} m horizontally before reaching the gate.`),
    dial({
      title: 'Bungee line', action: 'Attach cord',
      evidence: `The gate catches the counter. Its cord anchor is ${anchor} m above the lower marker.`,
      prompt: `Set the cord’s unstretched length so it first goes taut ${clearance} m above the marker.`,
      hint: 'Subtract the gap below the slack cord from the full height.',
    }, length, 'm', anchor, `The slack runs out after ${anchor} − ${clearance} = ${length} m. Only then does the cord stretch.`),
    dial({
      title: 'Summit winch', action: 'Power winch',
      evidence: `Weight ${weight} N · Final rise ${rise} m · Recovered elastic energy ${energy} J`,
      prompt: 'How much extra energy does the winch need to reach the summit without losses?',
      hint: 'Multiply weight by vertical rise, then subtract the recovered energy.',
    }, work - energy, 'J', 90, `The climb needs ${weight} × ${rise} = ${work} J. Add ${work} − ${energy} = ${work - energy} J to reach the top.`),
  ];
}

function biology(trial: number): Challenge[] {
  const bright = [36, 72, 108][trial];
  const middle = bright / 4;
  const dim = bright / 9;
  const samples = [[4, 6, 5], [5, 7, 6, 6], [7, 8, 10, 9, 11]][trial];
  const count = samples.length;
  const sum = samples.reduce((total, value) => total + value, 0);
  const mean = sum / count;

  return [
    pick({
      title: 'Dark start', action: 'Select leaves',
      evidence: 'We want to measure how light intensity affects the starch a leaf makes.',
      prompt: 'After a period in darkness, which starting batch should we use?',
      hint: 'If starch is present at the start, the final test could detect old reserves.',
    }, trial + 1,
    ['No starch detected', 'The plants used stored starch in the dark. Any new starch should now be easier to detect.'],
    ['Most starch present', 'Stored starch would contribute to the final reading. Start with depleted reserves.'],
    ['Initial starch unknown', 'Without a starting check we cannot tell how much starch was already there.']),
    dial({
      title: 'Lamp array', action: 'Set far lamp',
      evidence: `Point lamp model · 10 cm gives ${bright} units · 20 cm gives ${middle} units`,
      prompt: 'Set the expected light intensity at 30 cm for the third group.',
      hint: 'Intensity follows the inverse square law here. Tripling the distance divides intensity by 3².',
    }, dim, 'units', 20, `At three times the distance, light spreads across nine times the area. ${bright} ÷ 9 = ${dim} units.`),
    pick({
      title: 'Iodine screen', action: 'Read leaf',
      evidence: `The simulator has prepared ${count * 3} pale leaf samples after equal exposure times.`,
      prompt: 'Which colour after the iodine test indicates starch?',
      hint: 'Iodine starts yellow-brown and forms a dark complex with starch.',
    }, trial + 2,
    ['Blue-black', 'Blue-black indicates starch. A separate sensor measures the amount for comparison.'],
    ['Yellow-brown', 'An unchanged yellow-brown result means no starch was detected.'],
    ['Green', 'Green is the colour of chlorophyll. The prepared leaves have lost that pigment.']),
    dial({
      title: 'Starch meter', action: 'Record mean',
      evidence: `Starch sensor · Brightest group · ${samples.join(', ')} mg/g`,
      prompt: 'Set the mean starch content per gram of leaf in the brightest group.',
      hint: 'Add the sensor readings and divide by the number of plants sampled.',
    }, mean, 'mg/g', 14, `The readings total ${sum}. Dividing by ${count} gives a mean of ${mean} mg/g.`),
  ];
}

function chemistry(trial: number): Challenge[] {
  const powder = ['Chalk', 'Marble', 'Limestone'][trial];
  const start = [180, 265, 390][trial];
  const lost = [2, 4, 6][trial];
  const volume = lost / 2;
  const pressure = [4000, 6000, 8000][trial];
  const stroke = 0.5;
  const area = volume / 1000 / stroke;
  const force = pressure * area;

  return [
    pick({
      title: 'Gas source', action: 'Select powder',
      evidence: 'The crystal lift needs carbon dioxide. Its reaction tube holds dilute acid.',
      prompt: 'Which powder will release CO₂ in the reaction tube?',
      hint: 'Look for a carbonate. Its formula contains the group CO₃.',
    }, trial,
    [`${powder} (CaCO₃)`, 'Acid reacts with calcium carbonate to form a salt, water and carbon dioxide.'],
    ['Table salt (NaCl)', 'Table salt has no carbonate ions to supply CO₂.'],
    ['Sugar', 'Sugar contains carbon but dissolving it here does not produce CO₂.']),
    dial({
      title: 'Lost mass', action: 'Record mass',
      evidence: `Open balance trial · Before ${start} g · After ${start - lost} g · Only CO₂ escapes`,
      prompt: 'What mass of carbon dioxide did the reaction produce?',
      hint: 'The balance lost the mass of the gas that escaped. Subtract the final reading from the first.',
    }, lost, 'g', 10, `The escaping gas accounts for ${start} − ${start - lost} = ${lost} g. Total mass including the gas is conserved.`),
    pick({
      title: 'Faster fizz', action: 'Run collector',
      evidence: `Same mass of ${powder.toLowerCase()}, same excess acid and temperature`,
      prompt: `Which form should deliver the same ${lost} g of CO₂ fastest?`,
      hint: 'More exposed surface gives the acid more places to react at once.',
    }, trial + 2,
    ['Fine powder', 'Smaller particles expose more surface. They change the rate while the final yield stays the same.', 1],
    ['One solid lump', 'A lump hides most of its material inside, leaving little surface for the acid.', 0],
    ['Coarse chips', 'Chips expose more surface than a lump. Smaller particles expose even more.', .5]),
    dial({
      title: 'Lift work', action: 'Raise lift',
      evidence: `Regulated CO₂ thrust ${force} N upwards · Vertical stroke ${stroke} m`,
      prompt: 'How much work does the gas do as the piston rises?',
      hint: 'Work is force multiplied by distance in the direction of the force.',
    }, force * stroke, 'J', 30, `Work = ${force} × ${stroke} = ${force * stroke} J. The gas transfers this energy to the moving piston.`),
  ];
}

function optics(trial: number): Challenge[] {
  const surface = [60, 55, 50][trial];
  const incidence = 90 - surface;
  const lens = [4, 5, 8][trial];
  const focalLength = [8, 10, 12][trial];
  const focus = lens + focalLength;
  const secondLength = [6, 8, 5][trial];
  const beacon = focus + secondLength;

  return [
    dial({
      title: 'First mirror', action: 'Set incidence',
      evidence: `The lamp beam makes a ${surface}° angle with the flat face of the relay mirror.`,
      prompt: 'Set the angle of incidence measured from the normal.',
      hint: 'The normal is perpendicular to the mirror. The two angles add to 90°.',
    }, incidence, '°', 90, `The normal is at 90° to the face. The incidence angle is 90° − ${surface}° = ${incidence}°.`),
    pick({
      title: 'Prism', action: 'Trace ray',
      evidence: 'The reflected beam enters a glass prism from air at an angle to the normal.',
      prompt: 'How does the light bend as it enters the glass?',
      hint: 'Light travels more slowly in glass than in air. The angle to the normal gets smaller.',
    }, trial + 1,
    ['Towards the normal', 'The light slows on entering glass and bends towards the normal at this face.'],
    ['Away from the normal', 'That would give a larger angle, as when light passes from glass to air.'],
    ['No change of direction', 'A ray along the normal would pass straight through. This one arrives obliquely.']),
    pick({
      title: 'Lens rack', action: 'Fit lens',
      evidence: 'Parallel rays of one colour from the prism approach the lens along its axis.',
      prompt: 'Which glass lens in air brings the rays together at a real focus?',
      hint: 'Choose the shape that is thicker in the middle than at the edges.',
    }, trial,
    ['Double convex lens', 'A double convex lens in air converges the parallel rays to a focus beyond the lens.'],
    ['Double concave lens', 'A double concave lens spreads the rays apart in air.'],
    ['Flat glass plate', 'The rays leave a parallel-sided plate still parallel. They do not meet.']),
    dial({
      title: 'Beacon', action: 'Light beacon',
      evidence: `Rays spread right from the ${focus} cm mark · Second converging lens focal length ${secondLength} cm`,
      prompt: 'Where should the second lens sit to send parallel rays to the beacon?',
      hint: 'Make the first focus the front focal point of the second lens. Place the lens one focal length beyond it.',
    }, beacon, 'cm', 32, `Place it at ${focus} + ${secondLength} = ${beacon} cm. Rays from its front focal point emerge parallel.`),
  ];
}

const courses = { physics, biology, chemistry, optics };

export function challengeFor(island: Island, tier: number, variant: number): Challenge {
  const trial = ((variant % 3) + 3) % 3;
  return courses[island](trial)[tier];
}
