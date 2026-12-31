import OpenAI from 'openai';
import { WEB_SEARCH_USD, costOf, dailyCap, EMBED_DIMS, EMBED_MODEL, MODERATION_MODEL } from './config.js';

export class NotConfigured extends Error {}
export class SpendCapReached extends Error {}

/** OpenAI client that records tokens, cost and time for every call. */
export function createLlm(db, runId) {
  if (!process.env.OPENAI_API_KEY) throw new NotConfigured('OPENAI_API_KEY is not set');
  const client = new OpenAI({ maxRetries: 2, timeout: 60_000 });
  const calls = [];

  async function record(purpose, model, usage, started, extraCost = 0) {
    const call = { purpose, model, ...usage, cost_usd: costOf(model, usage) + extraCost, ms: Date.now() - started };
    calls.push(call);
    await db.query(
      `INSERT INTO llm_calls (run_id, purpose, model, input_tokens, cached_tokens, output_tokens, reasoning_tokens, cost_usd, ms)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [runId, purpose, model, call.input, call.cached, call.output, call.reasoning, call.cost_usd, call.ms],
    );
  }

  async function guard() {
    const [{ spent }] = await db.query(
      `SELECT COALESCE(sum(cost_usd), 0)::float8 AS spent FROM llm_calls
       WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    );
    if (spent >= dailyCap()) throw new SpendCapReached('Daily model spending cap reached');
  }

  return {
    calls,

    async json({ purpose, model, instructions, input, schema, maxTokens, effort = 'none', webSearches = 0 }) {
      costOf(model, {}); // fail before spending if the model has no price
      let problem;
      for (let attempt = 0; attempt < 2; attempt++) {
        await guard();
        const started = Date.now();
        const r = await client.responses.create({
          model,
          instructions,
          input,
          store: false,
          // Steadier output, so making a topic again gives a comparable result.
          ...(effort === 'none' || !/^gpt-[56]/.test(model) ? { temperature: 0 } : {}),
          max_output_tokens: maxTokens,
          // Only reasoning models accept this setting.
          ...(/^gpt-[56]/.test(model) ? { reasoning: { effort } } : {}),
          ...(webSearches ? { tools: [{ type: 'web_search', search_context_size: 'low' }], tool_choice: 'required', max_tool_calls: webSearches } : {}),
          text: { format: { type: 'json_schema', name: purpose, strict: true, schema } },
        });
        const u = r.usage;
        await record(purpose, model, {
          input: u?.input_tokens ?? 0,
          cached: u?.input_tokens_details?.cached_tokens ?? 0,
          output: u?.output_tokens ?? 0,
          reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
        }, started, r.output.filter((o) => o.type === 'web_search_call').length * WEB_SEARCH_USD);
        if (r.status === 'completed' && r.output_text) {
          try {
            return JSON.parse(r.output_text);
          } catch {
            problem = 'invalid JSON';
          }
        } else problem = r.incomplete_details?.reason || r.status || 'empty output';
      }
      throw new Error(`${purpose} failed twice: ${problem}`);
    },

    async embed(texts) {
      if (!texts.length) return [];
      await guard();
      const started = Date.now();
      const r = await client.embeddings.create({ model: EMBED_MODEL, input: texts, dimensions: EMBED_DIMS });
      await record('embed', EMBED_MODEL, { input: r.usage.prompt_tokens, cached: 0, output: 0, reasoning: 0 }, started);
      return r.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    },

    /** Returns the flagged category names for each text; empty means not flagged. */
    async moderate(texts) {
      if (!texts.length) return [];
      const started = Date.now();
      const r = await client.moderations.create({ model: MODERATION_MODEL, input: texts });
      await record('moderate', MODERATION_MODEL, { input: 0, cached: 0, output: 0, reasoning: 0 }, started);
      return r.results.map((x) =>
        x.flagged ? Object.entries(x.categories).filter(([, on]) => on).map(([name]) => name) : [],
      );
    },
  };
}
