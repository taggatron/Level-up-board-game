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
    preview: options.map(([, , preview], i) => preview ?? i / (options.length-1)),
    explanation: correct[1], wrong: options.map(([, feedback]) => feedback),
  };
}

function physics(trial: number): Challenge[] {
  const [mass, acceleration, flight, anchor, clearance, stiffness, stretch, rise] = [
    [2, 3, 2, 10, 3, 10, 3, 3],
    [3, 4, 1, 12, 2, 30, 2, 3],
    [2, 5, 2, 13, 5, 5, 4, 5],
  ][trial];
  const push = mass * acceleration;
  const speed = acceleration; // Launch from rest for one second.
  const gap = speed * flight;
  const length = anchor - clearance;
  const testForce = stiffness * stretch;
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
      evidence: `The gate stops the counter. Its cord anchor is ${anchor} m above the lower marker.`,
      prompt: `Set the cord’s unstretched length so it first goes taut ${clearance} m above the marker.`,
      hint: 'Subtract the gap below the slack cord from the full height.',
    }, length, 'm', anchor, `The slack runs out after ${anchor} − ${clearance} = ${length} m. Only then does the cord stretch.`),
    dial({
      title: 'Spring test', action: 'Calibrate',
      evidence: `Unstretched cord ${length} m · Test pull ${testForce} N · Extra length ${stretch} m`,
      prompt: 'The cord obeys Hooke’s law. Set its spring constant.',
      hint: 'Use k = F ÷ x. The extension x is the extra length.',
    }, stiffness, 'N/m', 35, `Each metre of stretch needs ${testForce} ÷ ${stretch} = ${stiffness} N of pull.`),
    dial({
      title: 'Rest point', action: 'Settle counter',
      evidence: `Weight ${weight} N · Spring constant ${stiffness} N/m`,
      prompt: 'Set the extension when the counter hangs still after bouncing.',
      hint: 'At equilibrium the pull equals the weight. Divide weight by spring constant.',
    }, extension, 'm', 6, `At rest the stretch is ${weight} ÷ ${stiffness} = ${extension} m. During the bounce it can stretch further.`),
    dial({
      title: 'Elastic store', action: 'Capture energy',
      evidence: `Spring constant ${stiffness} N/m · Resting extension ${extension} m`,
      prompt: 'How much elastic energy can the ideal winch recover from the cord?',
      hint: 'Use E = ½kx². Square the extension before multiplying.',
    }, energy, 'J', 50, `Elastic energy = ½ × ${stiffness} × ${extension}² = ${energy} J. The winch stores it for the climb.`),
    dial({
      title: 'Summit winch', action: 'Power winch',
      evidence: `Weight ${weight} N · Final rise ${rise} m · Recovered energy ${energy} J`,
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
  const low = [1, 2, 3][trial];
  const mid = [3, 6, 3][trial];
  const patterns: Option[] = [
    ['Rises at both steps', 'Compare each mean with the one before it. Both changes would need to be increases.', .5],
    ['Rises then levels off', 'A final plateau requires the middle and highest means to match.', 1],
    ['Only rises at the end', 'An initial plateau requires the lowest and middle means to match.', 0],
  ];
  const conclusions = [
    'Mean starch rose each time we increased the light in this trial.',
    'The two brighter groups had equal means. Extra light gave no further increase here.',
    'Only the brightest group had a higher mean. The two dimmer groups matched.',
  ];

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
    pick({
      title: 'Fair test', action: 'Set controls',
      evidence: 'Destarched plants · Same species, leaf age, temperature, water and CO₂ supply',
      prompt: 'We will vary light intensity. Which exposure schedule keeps the comparison fair?',
      hint: 'Changing both light intensity and time would give two possible causes for a change.',
    }, trial,
    ['Equal time for all', 'Equal exposure times let us compare intensities without also changing duration.'],
    ['Longer in dim light', 'More time in dim light could compensate for its lower intensity.'],
    ['Longer in bright light', 'A longer exposure might itself increase starch production.']),
    dial({
      title: 'Lamp array', action: 'Set far lamp',
      evidence: `Point lamp model · 10 cm gives ${bright} units · 20 cm gives ${middle} units`,
      prompt: 'Set the expected light intensity at 30 cm for the third group.',
      hint: 'Intensity follows the inverse square law here. Tripling the distance divides intensity by 3².',
    }, dim, 'units', 20, `At three times the distance, light spreads across nine times the area. ${bright} ÷ 9 = ${dim} units.`),
    dial({
      title: 'Replicates', action: 'Add plants',
      evidence: `Three intensity groups · ${dim}, ${middle} and ${bright} units · One plant per group so far`,
      prompt: `We need ${count} independent plants per group. How many more plants altogether?`,
      hint: 'Subtract one from the target for each group, then multiply by the number of groups.',
    }, 3 * (count - 1), 'plants', 16, `Add ${count - 1} per group, or ${3 * (count - 1)} plants. Repeats help us account for natural variation.`),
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
      evidence: `Separate starch sensor · Brightest group · ${samples.join(', ')} mg/g`,
      prompt: 'Set the mean starch content per gram of leaf in the brightest group.',
      hint: 'Add the sensor readings and divide by the number of plants sampled.',
    }, mean, 'mg/g', 14, `The readings total ${sum}. Dividing by ${count} gives a mean of ${mean} mg/g.`),
    pick({
      title: 'Leaf report', action: 'Log trend',
      evidence: `Light units ${dim} → ${middle} → ${bright} · Mean starch in mg/g ${low} → ${mid} → ${mean}`,
      prompt: 'How did mean starch change as light intensity increased in this trial?',
      hint: 'Read from low light to high light and compare both pairs of neighbouring values.',
    }, trial + 1, [patterns[trial][0], conclusions[trial], patterns[trial][2]], patterns[(trial + 1) % 3], patterns[(trial + 2) % 3]),
  ];
}

function chemistry(trial: number): Challenge[] {
  const powder = ['Chalk', 'Marble', 'Limestone'][trial];
  const start = [180, 265, 390][trial];
  const lost = [2, 4, 6][trial];
  const volume = lost / 2;
  const pressure = [4000, 6000, 8000][trial];
  const stroke = 0.5;
  // Set the simulated piston sweep equal to the volume collected (litres to m³).
  const area = volume / 1000 / stroke;
  const force = pressure * area;

  return [
    pick({
      title: 'Gas source', action: 'Select powder',
      evidence: 'The virtual lift needs carbon dioxide. Its reaction tube holds dilute acid.',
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
      evidence: `Repeat with a collector · Same mass of ${powder.toLowerCase()}, same excess acid and temperature`,
      prompt: `Which form should deliver the same ${lost} g of CO₂ fastest?`,
      hint: 'More exposed surface gives the acid more places to react at once.',
    }, trial + 2,
    ['Fine powder', 'Smaller particles expose more surface. They change the rate while the final yield stays the same.', 1],
    ['One solid lump', 'A lump hides most of its material inside, leaving little surface for the acid.', 0],
    ['Coarse chips', 'Chips expose more surface than a lump. Smaller particles expose even more.', .5]),
    dial({
      title: 'Gas collector', action: 'Set volume',
      evidence: `Collected CO₂ mass ${lost} g · Model gas density 2 g per litre`,
      prompt: 'How much space does the gas fill in this collector?',
      hint: 'Divide mass by density. Every litre holds 2 g of this gas.',
    }, volume, 'L', 6, `Gas volume = mass ÷ density = ${lost} ÷ 2 = ${volume} L.`),
    pick({
      title: 'Gas check', action: 'Verify gas',
      evidence: `Collector holds ${volume} L · A separate test sample goes to the limewater sensor.`,
      prompt: 'What initial change in clear limewater supports the presence of CO₂?',
      hint: 'Carbon dioxide forms tiny particles of insoluble calcium carbonate in limewater.',
    }, trial + 1,
    ['Turns milky', 'The suspended calcium carbonate scatters light, giving the limewater a milky appearance.'],
    ['Stays clear', 'The initial reaction should produce a visible suspension of solid particles.'],
    ['Turns blue-black', 'That colour belongs to the iodine test for starch. Look for cloudiness here.']),
    dial({
      title: 'Piston force', action: 'Set thrust',
      evidence: `CO₂ lift · Pressure difference ${pressure} Pa · Piston area ${area} m²`,
      prompt: 'Set the upward force from the pressure difference across the piston.',
      hint: 'Multiply the pressure difference by the piston area. One pascal is one newton per square metre.',
    }, force, 'N', 60, `Force = pressure difference × area = ${pressure} × ${area} = ${force} N.`),
    dial({
      title: 'Lift work', action: 'Raise lift',
      evidence: `Regulated force ${force} N upwards · Vertical stroke ${stroke} m`,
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
    dial({
      title: 'Ray relay', action: 'Open relay',
      evidence: `Angle of incidence ${incidence}° · The normal lies between the two rays.`,
      prompt: 'Set the full angle between the incident and reflected rays at the mirror.',
      hint: 'Reflection gives equal angles on the two sides of the normal. Add those angles.',
    }, 2 * incidence, '°', 100, `The two rays make a V with an opening of ${incidence}° + ${incidence}° = ${2 * incidence}°.`),
    pick({
      title: 'Periscope', action: 'Fit mirrors',
      evidence: 'The relay sends a horizontal beam to a periscope below the prism.',
      prompt: 'Which mirror pair turns the beam straight up, then back to its original direction?',
      hint: 'A 45° mirror turns a horizontal beam through 90°. The second mirror must undo the turn.',
    }, trial + 2,
    ['Parallel 45° mirrors', 'The first reflection sends the beam up. The parallel second mirror sends it forwards again.'],
    ['Two vertical mirrors', 'A vertical face reflects a horizontal beam straight back. It cannot lift the beam.'],
    ['Opposing 45° slopes', 'Opposite slopes turn the lifted beam back towards the lamp.']),
    pick({
      title: 'Prism', action: 'Trace ray',
      evidence: 'The raised beam enters a glass prism from air at an angle to the normal.',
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
      title: 'Focal point', action: 'Place focus',
      evidence: `Parallel rays travel right · Lens at ${lens} cm on the rail · Focal length ${focalLength} cm`,
      prompt: 'Which mark on the rail is the focus of the first lens?',
      hint: 'Start at the lens mark and move one focal length in the direction of the light.',
    }, focus, 'cm', 26, `The focus is one focal length to the right. Its rail mark is ${lens} + ${focalLength} = ${focus} cm.`),
    dial({
      title: 'Beacon', action: 'Light beacon',
      evidence: `Rays spread right from the ${focus} cm mark · Second converging lens focal length ${secondLength} cm`,
      prompt: 'Where should the second lens sit to send parallel rays to the lighthouse?',
      hint: 'Make the first focus the front focal point of the second lens. Place the lens one focal length beyond it.',
    }, beacon, 'cm', 32, `Place it at ${focus} + ${secondLength} = ${beacon} cm. Rays from its front focal point emerge parallel.`),
  ];
}

const courses = { physics, biology, chemistry, optics };

export function challengeFor(island: Island, tier: number, variant: number): Challenge {
  const trial = ((variant % 3) + 3) % 3;
  return courses[island](trial)[tier];
}
