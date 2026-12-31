export const PIPELINE_VERSION = 'v8';
export const EMBED_MODEL = 'text-embedding-3-small';
export const EMBED_DIMS = 512;
export const MODERATION_MODEL = 'omni-moderation-latest';

export const generatorModel = () => process.env.GENERATOR_MODEL || 'gpt-6-luna';
export const judgeModel = () => process.env.JUDGE_MODEL || 'gpt-5.6-luna';
export const checkerModel = () => process.env.CHECKER_MODEL || 'gpt-6.1-terra';
/** The model and thinking effort for each job. */
export const currentModels = () => ({
  generator: { model: generatorModel(), effort: 'none' },
  judge: { model: judgeModel(), effort: 'none' },
  checker: { model: checkerModel(), effort: process.env.CHECKER_EFFORT || 'low' },
});
export const dailyCap = () => {
  const n = Number(process.env.DAILY_SPEND_CAP_USD || 0.25);
  return Number.isFinite(n) && n >= 0 ? n : 0.25;
};

export const MAX_FACTS = 10;
export const MAX_CANDIDATES = 14;
export const MAX_CHARS = 140;
export const MIN_FUN = 3;
export const JUDGE_BATCH = 7; // small batches run side by side, which is faster and more careful
export const AGE_FLOORS = [6, 8, 10];

// US dollars per 1M tokens, standard tier, prompts under 272K tokens.
// Source: https://developers.openai.com/api/docs/pricing, read 2026-12-30.
export const PRICES = {
  'gpt-6-luna': { in: 0.1, cached: 0.01, out: 0.5 },
  'gpt-5.6-luna': { in: 0.2, cached: 0.02, out: 1.2 },
  'gpt-5.4-nano': { in: 0.2, cached: 0.02, out: 1.25 },
  'gpt-5.4-mini': { in: 0.75, cached: 0.075, out: 4.5 },
  'gpt-4.1-mini': { in: 0.4, cached: 0.1, out: 1.6 },
  'gpt-4o-mini': { in: 0.15, cached: 0.075, out: 0.6 },
  'gpt-6.1-terra': { in: 1, cached: 0.05, out: 5 },
  'gpt-6.2-sol': { in: 2, cached: 0.1, out: 10 },
  'text-embedding-3-small': { in: 0.02, cached: 0.02, out: 0 },
  'omni-moderation-latest': { in: 0, cached: 0, out: 0 },
};

export const WEB_SEARCH_USD = 0.01; // per call; the text it finds is billed as input tokens

export function costOf(model, { input = 0, cached = 0, output = 0 }) {
  const p = PRICES[model];
  // Refuse to guess: an unpriced model would silently break the cost report.
  if (!p) throw new Error(`No price configured for model "${model}"`);
  return ((input - cached) * p.in + cached * p.cached + output * p.out) / 1e6;
}
