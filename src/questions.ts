export interface Question {
  q: string;
  options: string[];
  a: number;
}

export const BIOLOGY_QUESTIONS: Question[] = [
  { q: "Which part of a plant cell absorbs light energy for photosynthesis?", options: ["Nucleus", "Ribosome", "Chloroplast", "Mitochondria"], a: 2 },
  { q: "What is the function of the mitochondria?", options: ["Protein synthesis", "Aerobic respiration", "Controls the cell", "Photosynthesis"], a: 1 },
  { q: "Which process involves the movement of water across a membrane?", options: ["Active transport", "Diffusion", "Osmosis", "Transpiration"], a: 2 },
  { q: "What type of cell division produces identical cells for growth?", options: ["Meiosis", "Mitosis", "Binary fission", "Fertilisation"], a: 1 },
  { q: "Which enzyme breaks down starch into sugars?", options: ["Protease", "Lipase", "Amylase", "Maltase"], a: 2 },
  { q: "What is the role of valves in the human heart?", options: ["Pump blood", "Prevent backflow", "Carry oxygen", "Fight infection"], a: 1 },
  { q: "Which blood vessels carry blood away from the heart?", options: ["Veins", "Arteries", "Capillaries", "Vena cava"], a: 1 },
  { q: "What do white blood cells produce to destroy pathogens?", options: ["Antigens", "Antibodies", "Red blood cells", "Platelets"], a: 1 },
  { q: "How do bacteria make you feel ill?", options: ["Invading cells", "Producing toxins", "Eating tissues", "Stopping heart"], a: 1 },
  { q: "What is the word equation for aerobic respiration?", options: ["Glucose + Oxygen -> Carbon dioxide + Water", "Glucose -> Lactic acid", "Carbon dioxide + Water -> Glucose", "Oxygen -> Glucose"], a: 0 },
  { q: "What are the basic building blocks of all living organisms?", options: ["Tissues", "Organs", "Cells", "Organ systems"], a: 2 },
  { q: "Which structure is present in plant cells but not in animal cells?", options: ["Cell membrane", "Cytoplasm", "Cell wall", "Mitochondria"], a: 2 },
  { q: "Which component of blood is responsible for clotting?", options: ["Red blood cells", "White blood cells", "Plasma", "Platelets"], a: 3 },
  { q: "What is the independent variable in an experiment investigating the effect of temperature on enzyme activity?", options: ["Rate of reaction", "Volume of enzyme", "Temperature", "pH"], a: 2 },
  { q: "In a microscope, which part do you turn to focus the image clearly?", options: ["Objective lens", "Stage", "Fine focusing dial", "Light source"], a: 2 },
  { q: "What is a pathogen?", options: ["A type of white blood cell", "A microorganism that causes disease", "An antibody", "A chemical that kills bacteria"], a: 1 },
  { q: "Which of these is a non-communicable disease?", options: ["Influenza", "Measles", "Coronary heart disease", "Salmonella"], a: 2 },
  { q: "What is the name of the process by which plants lose water through their leaves?", options: ["Translocation", "Evaporation", "Transpiration", "Condensation"], a: 2 },
  { q: "Which tissues transport dissolved sugars in a plant?", options: ["Xylem", "Phloem", "Epidermis", "Palisade mesophyll"], a: 1 },
  { q: "Which cells in the leaf are adapted to open and close the stomata?", options: ["Palisade cells", "Spongy mesophyll cells", "Guard cells", "Epidermal cells"], a: 2 }
];

export const PHYSICS_QUESTIONS: Question[] = [
  { q: "What is the formula for calculating speed?", options: ["Distance / Time", "Time / Distance", "Distance x Time", "Mass / Volume"], a: 0 },
  { q: "What unit is used to measure force?", options: ["Newtons", "Joules", "Watts", "Kilograms"], a: 0 },
  { q: "What does horizontal line on a distance-time graph represent?", options: ["Stationary", "Constant speed", "Accelerating", "Decelerating"], a: 0 },
  { q: "According to Newton's second law, what is the equation for force?", options: ["Mass x Acceleration", "Mass / Acceleration", "Acceleration / Mass", "Mass + Acceleration"], a: 0 },
  { q: "What is the unit of acceleration?", options: ["m/s²", "m/s", "N/kg", "J/s"], a: 0 },
  { q: "What is the relationship between weight and mass?", options: ["Weight = Mass x g", "Mass = Weight x g", "Weight = Mass / g", "Weight = Mass + g"], a: 0 },
  { q: "What is terminal velocity?", options: ["Constant maximum velocity of a falling object", "Initial velocity of a falling object", "Velocity of an object in space", "Velocity when acceleration is maximum"], a: 0 },
  { q: "Thinking distance + Braking distance = ?", options: ["Stopping distance", "Total distance", "Reaction distance", "Collision distance"], a: 0 },
  { q: "Which of these is a scalar quantity?", options: ["Speed", "Velocity", "Force", "Displacement"], a: 0 },
  { q: "Which of these is a vector quantity?", options: ["Velocity", "Speed", "Distance", "Mass"], a: 0 },
  { q: "What is Newton's First Law?", options: ["Object remains in same state unless a force acts", "Every action has an equal/opposite reaction", "Force = mass x acceleration", "Energy cannot be destroyed"], a: 0 },
  { q: "What is Newton's Third Law?", options: ["Every action has an equal/opposite reaction", "Force = mass x acceleration", "What goes up must come down", "Objects in motion stay in motion"], a: 0 },
  { q: "What does the gradient of a velocity-time graph represent?", options: ["Acceleration", "Distance travelled", "Speed", "Time"], a: 0 },
  { q: "What does the area under a velocity-time graph represent?", options: ["Distance travelled", "Acceleration", "Average speed", "Time taken"], a: 0 },
  { q: "What factor does NOT affect thinking distance?", options: ["Condition of the brakes", "Tiredness", "Alcohol", "Distractions"], a: 0 },
  { q: "What happens to the braking distance if speed doubles?", options: ["x4", "x2", "x0.5", "x8"], a: 0 },
  { q: "In a collision, what changes momentum?", options: ["Force", "Temperature", "Distance", "Energy"], a: 0 },
  { q: "What is the typical reaction time of a human?", options: ["0.2 - 0.9 s", "1.0 - 2.0 s", "0.01 - 0.05 s", "3.0 - 4.0 s"], a: 0 },
  { q: "In Free-body diagrams, what do arrows represent?", options: ["Forces acting on the object", "Speed of the object", "Path of motion", "Mass of the object"], a: 0 },
  { q: "Hooke's Law states that force is proportional to...", options: ["Extension", "Speed", "Mass", "Distance"], a: 0 }
];

// OCR GCSE (9-1) Combined Science A (Gateway Science, J250) - Foundation Tier
// Topic C1: Particles (C1.1 The particle model, C1.2 Atomic structure)
export const CHEMISTRY_C1_QUESTIONS: Question[] = [
  { q: "How are particles arranged in a solid?", options: ["Far apart and moving fast", "In regular rows, tightly packed", "Randomly arranged and sliding past each other", "Spread out to fill the container"], a: 1 },
  { q: "How do particles move in a solid?", options: ["They vibrate around fixed positions", "They move freely in all directions", "They slide past each other", "They do not move at all"], a: 0 },
  { q: "How do particles behave in a liquid?", options: ["Locked in fixed positions", "Far apart with huge gaps", "Close together and able to move past each other", "Not moving at all"], a: 2 },
  { q: "Which state of matter can be easily compressed (squashed)?", options: ["Solid", "Liquid", "Ice", "Gas"], a: 3 },
  { q: "What is the change of state from a solid to a liquid called?", options: ["Freezing", "Condensing", "Melting", "Boiling"], a: 2 },
  { q: "What is the change of state from a gas to a liquid called?", options: ["Evaporating", "Condensing", "Melting", "Freezing"], a: 1 },
  { q: "What is the change of state from a liquid to a solid called?", options: ["Freezing", "Boiling", "Melting", "Evaporating"], a: 0 },
  { q: "What happens to the particles in a gas when it is heated?", options: ["They lose energy and slow down", "They disappear", "They shrink in size", "They gain energy and move faster"], a: 3 },
  { q: "Which of these is a physical change, not a chemical change?", options: ["Burning wood", "Iron rusting", "Baking a cake", "Ice melting into water"], a: 3 },
  { q: "What always happens during a chemical change?", options: ["New substances are formed", "Only the shape changes", "It is always easy to reverse", "A solid simply melts"], a: 0 },
  { q: "What is the centre of an atom called?", options: ["Shell", "Nucleus", "Electron", "Orbit"], a: 1 },
  { q: "Which two particles are found inside the nucleus of an atom?", options: ["Protons and electrons", "Electrons and neutrons", "Protons and neutrons", "Electrons only"], a: 2 },
  { q: "What is the relative electrical charge of a proton?", options: ["+1", "-1", "0", "+2"], a: 0 },
  { q: "What is the relative electrical charge of an electron?", options: ["+1", "0", "+2", "-1"], a: 3 },
  { q: "What is the relative electrical charge of a neutron?", options: ["+1", "0", "-1", "-2"], a: 1 },
  { q: "Where are electrons found in an atom?", options: ["Inside the nucleus", "Stuck to neutrons", "In shells around the nucleus", "Outside the atom completely"], a: 2 },
  { q: "Why does an atom have no overall electrical charge?", options: ["It only contains neutrons", "It has equal numbers of protons and electrons", "Protons have no charge", "Electrons have a positive charge"], a: 1 },
  { q: "What does the atomic number of an element tell you?", options: ["The number of neutrons", "The total protons plus neutrons", "The number of shells", "The number of protons"], a: 3 },
  { q: "How do you find the mass number of an atom?", options: ["Protons + neutrons", "Protons + electrons", "Neutrons + electrons", "Protons only"], a: 0 },
  { q: "Which early model pictured the atom as a positive ball with negative electrons scattered inside it?", options: ["Nuclear model", "Solid sphere model", "Plum pudding model", "Bohr shell model"], a: 2 },
  { q: "What is the relative mass of a proton and a neutron?", options: ["0", "1", "-1", "10"], a: 1 },
  { q: "A lithium atom has 3 protons and a mass number of 7. How many neutrons does it have?", options: ["4", "3", "7", "10"], a: 0 },
  { q: "A carbon atom has 6 protons. How many electrons does it have?", options: ["12", "3", "6", "0"], a: 2 },
  { q: "Isotopes are atoms of the same element with different numbers of which particle?", options: ["Protons", "Electrons", "Shells", "Neutrons"], a: 3 }
];

// OCR GCSE (9-1) Combined Science A (Gateway Science, J250) - Foundation Tier
// Topic C2: Elements, compounds and mixtures (C2.1 Purity & separating mixtures, C2.2 Bonding, C2.3 Properties of materials)
export const CHEMISTRY_C2_QUESTIONS: Question[] = [
  { q: "What is an element?", options: ["A substance made of only one type of atom", "Two substances mixed together", "Two different elements joined together", "Any liquid found in a lab"], a: 0 },
  { q: "What is a compound?", options: ["One type of atom on its own", "Different substances mixed but not joined", "Two or more different elements chemically joined", "A mixture of metals only"], a: 2 },
  { q: "How is a mixture different from a compound?", options: ["A mixture only has one element", "The substances in a mixture are not chemically joined", "A mixture cannot be separated", "A mixture always melts at one exact temperature"], a: 1 },
  { q: "How does a pure substance melt compared to a mixture?", options: ["Over a wide range of temperatures", "It never melts", "Only below 0 °C", "At one sharp, fixed temperature"], a: 3 },
  { q: "What is a formulation, such as paint or medicine?", options: ["A pure chemical element", "A useful mixture made to an exact recipe", "A single type of gas", "A solid that cannot dissolve"], a: 1 },
  { q: "Which method separates an insoluble solid (like sand) from water?", options: ["Chromatography", "Fractional distillation", "Filtration", "Condensing"], a: 2 },
  { q: "Which method is used to get salt crystals from salt water?", options: ["Crystallisation", "Filtration", "Sieving", "Chromatography"], a: 0 },
  { q: "Which method is used to collect pure water from salty water?", options: ["Filtration", "Chromatography", "Freezing", "Simple distillation"], a: 3 },
  { q: "Which method separates a mixture of liquids with different boiling points?", options: ["Filtration", "Fractional distillation", "Crystallisation", "Melting"], a: 1 },
  { q: "Which technique is used to separate the coloured dyes in ink?", options: ["Paper chromatography", "Filtration", "Simple distillation", "Crystallisation"], a: 0 },
  { q: "Why is the start line in paper chromatography drawn in pencil instead of ink?", options: ["Pencil is brighter than ink", "Ink does not write on paper", "Pencil speeds up the water", "Pencil is insoluble so it will not dissolve"], a: 3 },
  { q: "How many spots does a pure substance produce on a chromatogram?", options: ["Two spots", "Three spots", "One spot", "No spots"], a: 2 },
  { q: "Where are metals found on the Periodic Table?", options: ["On the left and in the middle", "Only in Group 0", "Only at the top right", "Only in the bottom row"], a: 0 },
  { q: "What happens to electrons during ionic bonding between a metal and a non-metal?", options: ["They are shared equally", "They are transferred from the metal to the non-metal", "They are destroyed", "They stay in the nucleus"], a: 1 },
  { q: "How is a covalent bond formed between two non-metal atoms?", options: ["By losing protons", "By transferring neutrons", "By sharing a pair of electrons", "By mixing metals together"], a: 2 },
  { q: "What is an ion?", options: ["A neutral atom with extra neutrons", "A type of metal mixture", "A solid made of carbon", "An atom that has lost or gained electrons"], a: 3 },
  { q: "Why are metals good conductors of electricity?", options: ["They have free electrons that can move and carry charge", "They have no electrons", "They are made of non-metals", "Their atoms cannot vibrate"], a: 0 },
  { q: "What does it mean if a metal is malleable?", options: ["It breaks easily like glass", "It can be hammered or bent into shape", "It dissolves in water", "It is a gas at room temperature"], a: 1 },
  { q: "Why do small covalent molecules like water and oxygen have low boiling points?", options: ["They have no bonds at all", "They are made of metals", "Their covalent bonds are very weak", "They have weak forces between the molecules"], a: 3 },
  { q: "When can an ionic compound (like sodium chloride) conduct electricity?", options: ["Only when it is a dry solid", "Never under any conditions", "When molten or dissolved in water", "Only when frozen"], a: 2 },
  { q: "Why do ionic compounds have high melting points?", options: ["They have strong forces between oppositely charged ions", "They have weak forces between molecules", "They are made of gases", "They have no charged particles"], a: 0 },
  { q: "Why is diamond very hard with a very high melting point?", options: ["It is made of metal atoms", "Each carbon atom has four strong covalent bonds", "It has weak forces between small molecules", "Its layers slide over each other easily"], a: 1 },
  { q: "Why is graphite soft and slippery?", options: ["It melts at room temperature", "It has no covalent bonds", "Its layers of carbon atoms can slide over each other", "It is a liquid"], a: 2 },
  { q: "Why are alloys usually harder than pure metals?", options: ["Alloys have no electrons", "Alloys are always non-metals", "Alloys melt at a lower temperature", "Different-sized atoms stop the layers from sliding"], a: 3 }
];

export const CHEMISTRY_C1_C2_QUESTIONS: Question[] = [
  ...CHEMISTRY_C1_QUESTIONS,
  ...CHEMISTRY_C2_QUESTIONS
];
