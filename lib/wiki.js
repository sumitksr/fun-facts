import { UNSAFE } from './checks.js';
import { normTopic, numbersIn, sentences } from './text.js';

// Wikimedia asks clients for contact details and may throttle those that give none.
const UA = process.env.WIKI_USER_AGENT || 'fun-facts-prototype/0.1';
const EN = 'https://en.wikipedia.org/w/api.php';
const SIMPLE = 'https://simple.wikipedia.org/w/api.php';
const DATA = 'https://www.wikidata.org/w/api.php';

// Wikipedia limits busy clients, so at most two requests are in flight at once.
let free = 2;
const waiting = [];
async function slot(fn) {
  if (free > 0) free--;
  else await new Promise((go) => waiting.push(go));
  try {
    return await fn();
  } finally {
    if (waiting.length) waiting.shift()();
    else free++;
  }
}

function api(base, params) {
  const url = `${base}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`;
  return slot(async () => {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15_000) });
      if (r.ok) return r.json();
      if (attempt === 3 || (r.status !== 429 && r.status < 500)) throw new Error(`Wikipedia returned ${r.status}`);
      const asked = Number(r.headers.get('retry-after')) || 0;
      await new Promise((ok) => setTimeout(ok, Math.min(Math.max(asked, 2 ** attempt), 20) * 1000));
    }
  });
}

const views = (p) => Object.values(p.pageviews || {}).reduce((a, b) => a + (b || 0), 0);
const isDisambiguation = (p) => p.pageprops?.disambiguation !== undefined;

async function lookup(title) {
  const j = await api(EN, {
    action: 'query', titles: title, redirects: '1', prop: 'pageprops|description|info|pageviews',
    ppprop: 'disambiguation|wikibase_item', pvipdays: '7',
  });
  const page = j.query?.pages?.[0];
  return !page || page.missing || page.invalid ? null : page;
}

async function search(term) {
  const j = await api(EN, {
    action: 'query', generator: 'search', gsrsearch: term, gsrlimit: '20',
    prop: 'pageprops|description|pageviews', ppprop: 'disambiguation|wikibase_item', pvipdays: '7',
  });
  return (j.query?.pages || []).filter((p) => !isDisambiguation(p)).sort((a, b) => a.index - b.index);
}

/**
 * Turns typed text into one Wikipedia page, plus other pages with the same name.
 * Returns null when nothing matches, rather than settling for a loosely related page.
 */
export async function resolve(query) {
  const typed = query.trim().replace(/[|#<>[\]{}_]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!typed) return null;
  let page = await lookup(typed);
  let others = [];

  if (!page) {
    const j = await api(EN, { action: 'query', list: 'search', srsearch: typed, srlimit: '1', srinfo: 'suggestion', srprop: '' });
    const suggestion = j.query?.searchinfo?.suggestion;
    if (suggestion) page = await lookup(suggestion);
    if (!page) return null;
  }
  if (isDisambiguation(page)) {
    const base = normTopic(page.title.replace(/ \(disambiguation\)$/, ''));
    const same = (await search(base))
      .filter((p) => normTopic(p.title.replace(/ \([^)]*\)$/, '')) === base)
      .sort((a, b) => views(b) - views(a));
    if (!same.length) return null;
    page = await lookup(same[0].title);
    others = same.slice(1, 6).map((p) => ({ title: p.title, description: p.description || '' }));
  }
  return {
    key: page.pageprops?.wikibase_item || `enwiki:${page.pageid}`,
    title: page.title,
    description: page.description || '',
    popularity: views(page),
    others,
  };
}

const SKIP = /^(references|notes|citations|sources|bibliography|further reading|external links|see also|footnotes|works cited|gallery|filmography|discography)$/i;

async function article(base, title, site) {
  const j = await api(base, {
    action: 'query', titles: title, redirects: '1', prop: 'extracts|revisions', explaintext: '1', rvprop: 'ids',
  });
  const page = j.query?.pages?.[0];
  if (!page?.extract) return [];
  const revision = page.revisions?.[0]?.revid;
  const url = `https://${site}/w/index.php?title=${encodeURIComponent(page.title.replace(/ /g, '_'))}&oldid=${revision}`;
  const out = [];
  let section = 'Introduction';
  let skipping = false;
  for (const line of page.extract.split('\n')) {
    const h = line.match(/^(=+)\s*(.+?)\s*=+$/);
    if (h) {
      if (h[1].length === 2) skipping = SKIP.test(h[2]);
      section = h[2];
    } else if (!skipping) {
      for (const text of sentences(line)) {
        if (text.length >= 40 && text.length <= 350 && !UNSAFE.test(text)) out.push({ text, section, url, revision });
      }
    }
  }
  return out;
}

const INTERESTING = /\b(only|largest|smallest|longest|oldest|youngest|fastest|slowest|tallest|deepest|heaviest|hottest|coldest|first|last|most|never|unlike|despite|surprising\w*|unusual\w*|unique\w*|rare\w*|can|able|up to|as much as|more than|entire|even|record|named after|invented|discovered|nickname\w*|world's)\b/gi;

/**
 * Picks about `budget` characters of source text, enough for most whole articles.
 * A tighter budget once dropped "They have three hearts" from the octopus article.
 * No randomness, so reruns see the same text.
 */
export function selectSentences(all, budget = 30_000) {
  const scored = all.map((s, i) => ({
    ...s,
    i,
    score: (s.text.match(INTERESTING) || []).length + (numbersIn(s.text).size ? 1 : 0) + (s.section === 'Introduction' ? 1.5 : 0),
  }));
  let used = 0;
  const picked = [];
  for (const s of scored.sort((a, b) => b.score - a.score || a.i - b.i)) {
    if (used + s.text.length > budget) continue;
    used += s.text.length;
    picked.push(s);
  }
  return picked.sort((a, b) => a.i - b.i).map(({ i, score, ...s }, n) => ({ id: n + 1, ...s }));
}

export async function gather(topic) {
  const wikidata = topic.key.startsWith('Q')
    ? (await api(DATA, { action: 'wbgetentities', ids: topic.key, props: 'aliases|claims|sitelinks', languages: 'en' })).entities?.[topic.key]
    : null;
  const simpleTitle = wikidata?.sitelinks?.simplewiki?.title;
  const [simple, english, redirects] = await Promise.all([
    simpleTitle ? article(SIMPLE, simpleTitle, 'simple.wikipedia.org') : [],
    article(EN, topic.title, 'en.wikipedia.org'),
    api(EN, { action: 'query', titles: topic.title, prop: 'redirects', rdlimit: '500', rdnamespace: '0', rdprop: 'title|fragment' }),
  ]);
  const ids = (prop) => (wikidata?.claims?.[prop] || []).map((c) => c.mainsnak?.datavalue?.value?.id);
  const human = ids('P31').includes('Q5');
  const kind = human && !wikidata.claims?.P570 ? 'living person'
    : /\b(fiction\w*|film|movie|character|novel|television|video game|franchise|kaiju|comics?)\b/i.test(topic.description) ? 'fiction'
    : /\b(god|goddess|deity|mytholog\w*|religio\w*|legendary|folklore)\b/i.test(topic.description) ? 'belief'
    : 'general';

  const names = [
    topic.title,
    topic.title.replace(/ \([^)]*\)$/, ''),
    ...(wikidata?.aliases?.en || []).map((a) => a.value),
    // A redirect into a section is a narrower subject, not another name for the topic.
    ...(redirects.query?.pages?.[0]?.redirects || []).filter((r) => !r.fragment).map((r) => r.title),
  ];
  return {
    kind,
    aliases: [...new Set(names.map(normTopic).filter((a) => a && a.length <= 80))],
    sentences: selectSentences([...simple, ...english]),
  };
}
