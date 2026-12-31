import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeCheck, markStory, plainOpening, widenEvidence } from '../lib/checks.js';
import { costOf } from '../lib/config.js';
import { normTopic, numbersIn, singulars } from '../lib/text.js';
import { selectSentences } from '../lib/wiki.js';

const byId = new Map([[1, { text: 'An octopus has three hearts and 1,000 suckers.' }]]);
const check = (text, evidence = [1]) => codeCheck({ text, evidence }, byId)?.check ?? null;

test('code checks accept a supported fact and name the failed check otherwise', () => {
  assert.equal(check('Octopuses have 3 hearts.'), null);
  assert.equal(check('Octopuses have 1000 suckers.'), null);
  assert.equal(check('Octopuses have four hearts.'), 'true');
  assert.equal(check('Octopuses have three hearts.', [9]), 'true');
  assert.equal(check('Octopuses have three hearts.', []), 'true');
  assert.equal(check('They have three of them.'), 'clear');
  assert.equal(check('Octopuses are odd. Octopuses have three hearts.'), 'clear');
  assert.equal(check(`Octopuses ${'really '.repeat(30)}swim.`), 'clear');
  assert.equal(check('Octopuses drink beer.'), 'safe');
});

test('topic text is normalised', () => {
  assert.equal(normTopic('  The Moon! '), 'moon');
  assert.equal(normTopic('Pokémon'), 'pokemon');
  assert.equal(normTopic('The'), 'the');
  assert.ok(singulars('volcanoes').includes('volcano'));
  assert.ok(singulars('butterflies').includes('butterfly'));
  assert.ok(singulars('wolves').includes('wolf'));
  assert.deepEqual(singulars('grass'), []);
});

test('numbers match across words and digits', () => {
  assert.deepEqual([...numbersIn('three cats, 1,000 dogs, 2.5 km')].sort(), ['1000', '2.5', '3']);
  assert.deepEqual([...numbersIn('46 million km')], [...numbersIn('46,000,000 km')]);
});

test('cost uses the cached price and refuses unknown models', () => {
  assert.equal(costOf('gpt-6-luna', { input: 1e6, cached: 0, output: 1e6 }), 0.6);
  assert.ok(Math.abs(costOf('gpt-6-luna', { input: 1e6, cached: 1e6, output: 0 }) - 0.01) < 1e-12);
  assert.throws(() => costOf('mystery', {}), /No price/);
});

test('source selection keeps a counted detail over plain filler', () => {
  const filler = Array.from({ length: 50 }, () => ({ text: 'Octopuses live in the sea and eat crabs there.', section: 'Life' }));
  const picked = selectSentences([...filler, { text: 'They have three hearts.', section: 'Body' }], 200);
  assert.ok(picked.some((s) => s.text.includes('three hearts')));
});

test('a year from the sentence before is added as evidence, but not from another section', () => {
  const src = new Map([
    [1, { text: 'In 2012 she trained.', section: 'A' }],
    [2, { text: 'In 2016 she went to Rio.', section: 'B' }],
    [3, { text: 'She won four gold medals.', section: 'B' }],
  ]);
  assert.deepEqual(widenEvidence({ text: 'She won four golds in 2016.', evidence: [3] }, src), [2, 3]);
  assert.deepEqual(widenEvidence({ text: 'She won four golds in 2012.', evidence: [3] }, src), [3]);
});

test('only story facts keep the "In the films" opening', () => {
  const text = "In the films, the monster's suit weighed 100 kilograms.";
  assert.equal(plainOpening(text, 'real_world'), "The monster's suit weighed 100 kilograms.");
  assert.equal(plainOpening(text, 'inside_story'), text);
});

test('a story detail always says it is a story, or is refused when there is no room', () => {
  assert.equal(markStory('Godzilla breathes fire.'), 'In the stories, Godzilla breathes fire.');
  assert.equal(markStory('The monster breathes fire.'), 'In the stories, the monster breathes fire.');
  assert.equal(markStory('In the films, Godzilla breathes fire.'), 'In the films, Godzilla breathes fire.');
  assert.equal(markStory(`Godzilla ${'x'.repeat(125)}.`), null);
});
