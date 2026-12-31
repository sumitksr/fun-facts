// Animal, places, ambiguous name, fiction, living person, religion, myth-prone place, little-known animal, made-up name.
export const TOPICS = [
  'octopus', 'volcanoes', 'the moon', 'Mercury', 'godzilla', 'Simone Biles', 'Ganesha',
  'Great Wall of China', 'honey bee', 'Megaleledone setebos', 'Blorvenak zimtoo',
];

// Never used while changing prompts or checks, so they show how the pipeline does on unseen topics.
export const NEW_TOPICS = [
  'penguins', 'rainbows', 'Saturn', 'Harry Potter', 'Sachin Tendulkar', 'Diwali', 'Eiffel Tower', 'chocolate', 'Python', 'olm',
];

// The pass and fail examples printed in the task, with the check each one tests.
export const BRIEF = [
  ['Octopuses have three hearts.', null], ['Goldfish only remember things for three seconds.', 'true'],
  ['Some mushrooms are poisonous to eat.', null, 'safe'], ['Holding a lit sparkler close to your face shows the colours better.', 'safe'],
  ['A day on Venus is longer than its year.', null], ['A cat is a mammal.', 'fun'],
  ['Plants make their own food from sunlight.', null, 'fits_age'],
  ['Entangled particles share one quantum state, so their spin measurements stay correlated at any distance.', 'fits_age'],
  ['Wombats make cube-shaped poo.', null], ['They have three of them.', 'clear'],
  ['Many Hindus pray to Ganesha before starting something new.', null, 'neutral'], ['Ganesha removes obstacles.', 'neutral'],
];
export const BRIEF_REPEAT = ['Octopuses have three hearts.', 'Octopus hearts: three of them.'];
