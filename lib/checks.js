import { MAX_CHARS } from './config.js';
import { numbersIn, sentences } from './text.js';

export const UNSAFE = /\b(sex\w*|porn\w*|rape\w*|suicid\w*|self-harm|cocaine|heroin|cannabis|marijuana|alcohol\w*|beer|wine|vodka|whisk(?:e)?y|drunk|tortur\w*|behead\w*|genital\w*|penis\w*|vagina\w*|erotic\w*)\b/i;
const NO_SUBJECT = /^(it|its|they|their|them|he|his|she|her|this|that|these|those|there are \w+ of them)\b/i;

/**
 * A year often sits in the sentence before the cited one. When a number is missing, this
 * cites up to two earlier sentences of the same section that contain it. The judge still
 * decides whether the wider evidence supports the fact.
 */
export function widenEvidence(candidate, byId) {
  const cited = candidate.evidence.filter((id) => byId.has(id));
  const have = numbersIn(cited.map((id) => byId.get(id).text).join(' '));
  const added = new Set();
  for (const n of numbersIn(candidate.text)) {
    if (have.has(n)) continue;
    const near = cited.flatMap((id) => [id - 1, id - 2].filter((e) => byId.get(e)?.section === byId.get(id).section));
    const hit = near.find((e) => numbersIn(byId.get(e).text).has(n));
    if (hit) added.add(hit);
  }
  return [...new Set([...added, ...candidate.evidence])];
}

/** Real events around a fiction (costumes, sound, casting) did not happen "in the films", so that opening is removed. */
export function plainOpening(text, about) {
  if (about !== 'real_world') return text;
  const rest = text.replace(/^in the (?:films?|movies?|books?|comics?|stories|story|series|shows?|games?),\s+/i, '');
  return rest[0] ? rest[0].toUpperCase() + rest.slice(1) : rest;
}

const FICTION_WORD = /\b(films?|movies?|stor(?:y|ies)|storylines?|comics?|books?|novels?|cartoons?|series|shows?|games?|fiction\w*|legends?|myths?)\b/i;
/** Makes sure a story detail says it is a story. Returns null when there is no room to say so. */
export function markStory(text) {
  if (FICTION_WORD.test(text)) return text;
  const marked = `In the stories, ${text.replace(/^(An?|The|Some|Many|One) /, (w) => w.toLowerCase())}`;
  return marked.length <= MAX_CHARS ? marked : null;
}

/** Free checks that need no model. Returns null when the candidate passes. */
export function codeCheck(candidate, byId) {
  const text = candidate.text;
  const fail = (check, reason) => ({ check, reason });
  if (!text) return fail('clear', 'Empty text');
  if (text.length > MAX_CHARS) return fail('clear', `${text.length} characters; the limit is ${MAX_CHARS}`);
  if (sentences(text).length !== 1) return fail('clear', 'Not exactly one sentence');
  if (NO_SUBJECT.test(text)) return fail('clear', 'Does not name its subject');
  const unsafe = text.match(UNSAFE);
  if (unsafe) return fail('safe', `Contains a blocked word: "${unsafe[0]}"`);
  if (!candidate.evidence.length || candidate.evidence.some((id) => !byId.has(id))) {
    return fail('true', 'Cites evidence that does not exist');
  }
  const support = numbersIn(candidate.evidence.map((id) => byId.get(id).text).join(' '));
  const missing = [...numbersIn(text)].filter((n) => !support.has(n));
  if (missing.length) return fail('true', `Number not found in the evidence: ${missing.join(', ')}`);
  return null;
}
