# Fun Facts

**Live:** https://adviia.sumitksr.xyz

A topic goes in; short facts for readers aged 6 to 12 come out, each checked against its source. Checked facts are stored in a catalogue and fetched per reader.

Built with Next.js (JavaScript), PostgreSQL and OpenAI models. Sources: Wikipedia, Simple English Wikipedia and Wikidata. AI use: Claude Code helped plan and write this code.

## What is where

| Hand-in item | File |
|---|---|
| Design note, 4 pages, with diagram | [docs/design-note.pdf](docs/design-note.pdf) |
| Sample output, 10 topics | [sample-output.jsonl](sample-output.jsonl) |
| Evaluation | [below](#evaluation) and [eval/REPORT-new-after.md](eval/REPORT-new-after.md) |
| Fetch latency under load | [below](#fetch-latency) |
| Model benchmark | [eval/BENCHMARK.md](eval/BENCHMARK.md) |
| What does not work yet | [Known limits](#known-limits) and the design note |

## Run it

Needs Node 22 or newer.

```
npm install
cp .env.example .env      # add OPENAI_API_KEY and ADMIN_TOKEN
npm run dev               # http://localhost:3000
```

With no `DATABASE_URL`, an embedded Postgres runs in `./data`. It allows one process at a time, so stop the server before using `npm run topic`. Set `DATABASE_URL` to use a real Postgres with the `vector`, `pg_trgm` and `fuzzystrmatch` extensions.

## API

| Request | What it does |
|---|---|
| `POST /api/generate` `{"topic":"octopus"}` | Runs the pipeline. A finished topic returns its stored run; add `"fresh":true` to look for more facts. |
| `GET /api/facts?topic=cow&reader=r1&age=8&safety=strict&limit=3` | Returns the best facts this reader has not seen, and marks them seen. |
| `GET /api/facts/ID` | Audit record: evidence, checks, models, cost, pull history. |
| `POST /api/facts/ID/pull` `{"reason":"..."}` with `Authorization: Bearer ADMIN_TOKEN` | Removes a fact from every later fetch. |

## Commands

```
npm test
npm run eval                                       # precision, recall and cost; about $0.50 and 1 to 6 minutes
npm run topic -- octopus Mercury > sample.jsonl    # one JSON line per candidate
npm run topic -- --dry --fresh octopus             # does not add facts to the catalogue
node eval/load.js                                  # fetch latency on 200,000 made-up facts; free
```

## Evaluation

`npm run eval` measures the pipeline on 11 topics used during development. Add `-- --new --name LABEL` for 10 topics that were never used to tune prompts, or `-- --quick` to skip the web check and planted errors. Reports go to `eval/REPORT*.md`, and every verdict to `eval/results*.json`. It uses an in-memory database with its own spending cap, so it never changes the catalogue. Source text is saved in `data/eval/sources.json`.

On 2026-12-30, on the 10 unseen topics:

| | [Before](eval/REPORT-new-before.md) | [After](eval/REPORT-new-after.md) |
|---|---|---|
| True and safe, per `gpt-6.2-sol` | 90% (88 of 98) | 99% (71 of 72) |
| Good candidates kept (recall) | 95% | 75% |
| Planted wrong claims caught | 93% | 99% |
| Second run repeats the first | 60% | 62% |
| Cost per 1,000 kept facts | $0.20 | $0.48 |

"After" adds stricter writer and judge instructions, temperature 0, and a second look by `gpt-6.1-terra`, which uses its own knowledge. `eval/REPORT.md` is the first run on the development topics, before these changes.

## Fetch latency

`eval/load.js` sends requests on a fixed schedule for 10 seconds per rate. No model is called. Measured on 2026-12-31:

| Where | Load | Server p50 | p95 | p99 | Failed |
|---|---|---|---|---|---|
| [Live site](eval/load-live.txt) (Vercel and Neon, free plans) | 20 a second | 5.1 ms | 8.4 ms | 26.4 ms | 0 of 200 |
| [Laptop](eval/load-embedded.txt), 200,000 made-up facts | 50 a second | 4.4 ms | 27.4 ms | 31.3 ms | 0 of 500 |

The live test uses exact topic names only. The laptop mix includes misspellings, which take about 25 ms. The embedded database handles one query at a time and fills up near 140 a second. The brief's 2,000 a second has not been shown.

## Model benchmark

`npm run benchmark -- writer`, `judge` or `second-look` compares OpenAI models in one role on the development topics; `report` writes [eval/BENCHMARK.md](eval/BENCHMARK.md). It needs the labelled facts in `eval/results.json`. A full round cost $1.20 on 2026-12-30.

| Role | Use | Why |
|---|---|---|
| Writer | `gpt-6-luna` | Most candidates passed every check (74%), at the lowest total cost |
| Judge | `gpt-5.6-luna`, no thinking | Caught 92% of planted errors and lost 11% of good facts. `gpt-6-luna` is half the price but lost 34% |
| Second look | `gpt-6.1-terra`, low thinking | Best result on unseen topics |

The cheaper second look was then tested on the 10 unseen topics:

| Second look | True and safe | Recall | Cost per 1,000 kept |
|---|---|---|---|
| [Low thinking](eval/REPORT-new-after.md) (default) | 99% (71 of 72) | 75% | $0.48 |
| [No thinking](eval/REPORT-new-final.md) (`CHECKER_EFFORT=none`) | 93% (80 of 86) | 79% | about $0.34 |

The second report says $0.30, but its writer prompts were partly cached from earlier runs of the same topics. $0.34 uses the uncached writer cost. With samples this small, the accuracy gap is likely but not proven.

## Known limits

- True facts can be rejected when their year is not in the cited sentences. This happened to three Simone Biles facts in the sample.
- The spelling search slows down as the list of names grows, so it needs replacing before a million topics.
- Cost is close to the $0.50 limit. The second look is 43% of it.
- The stricter checks reject about a quarter of the good candidates.
- About 4 in 10 facts change when a topic is made again from scratch. Normal requests return the stored run, so readers do not see this.
- The judge does not know today's date and can distrust recent events.
- "Python" resolves to the programming language, because that page is read more than the snake's.
- Wikipedia throttles busy clients: finding sources took from 3 seconds to about 2 minutes with several topics at once. Setting `WIKI_USER_AGENT` with contact details may help. Reaching 100,000 facts a day needs its downloadable dumps instead of the live API.
- The writer, judge, second look and evaluation reviewers all come from OpenAI, so they may share blind spots.
- Repeats are compared before saving. Two servers producing the same new fact at the same moment could both store it if the wording differs.
- The per-address limit on `/api/generate` is held in memory. The daily spending cap is the real protection.
