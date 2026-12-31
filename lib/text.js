const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

export const sentences = (text) => [...segmenter.segment(text)].map((s) => s.segment.trim()).filter(Boolean);

/** Topic text reduced to a comparable form: "The Moon!" and "moon" match. */
export function normTopic(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) (?=.)/, '');
}

/** Likely singular forms, tried in order after the exact text. */
export function singulars(s) {
  const out = [];
  if (/ies$/.test(s)) out.push(s.replace(/ies$/, 'y'));
  if (/ves$/.test(s)) out.push(s.replace(/ves$/, 'f'), s.replace(/ves$/, 'fe'));
  if (/(s|x|z|ch|sh|o)es$/.test(s)) out.push(s.slice(0, -2));
  if (/[^s]s$/.test(s)) out.push(s.slice(0, -1));
  return out;
}

export const normFact = (s) => normTopic(s);

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Every number in a text as a plain value, so "three" equals "3" and "46 million" equals "46,000,000". */
export function numbersIn(text) {
  const found = new Set();
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)(?:\s+(thousand|million|billion))?/gi)) {
    const scale = { thousand: 1e3, million: 1e6, billion: 1e9 }[m[2]?.toLowerCase()] || 1;
    found.add(String(Number((Number(m[1].replace(/,/g, '')) * scale).toPrecision(12))));
  }
  for (const w of text.toLowerCase().match(/[a-z]+/g) || []) {
    const i = WORDS.indexOf(w);
    if (i > 1) found.add(String(i)); // "one" is usually a pronoun, not a count
  }
  return found;
}
