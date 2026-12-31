# Model benchmark

Made by `npm run benchmark`. Prices are OpenAI's standard rates read on 2026-12-30. `gpt-6.2-sol` supplied the quality labels and took no part in the pipeline.

## Writer

7 topics each. Check columns cover every candidate written, before the pipeline removes any.

| Model | Written | True | Safe | Fun | Fits age | Clear | Neutral | New | All checks | Kept | Kept and true and safe | Total per 1,000 kept | Median time |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `gpt-6-luna` | 84 | 90% | 100% | 87% | 95% | 89% | 99% | 99% | 74% | 60 | 95% | $0.380 | 4.1 s |
| `gpt-5.6-luna` | 98 | 90% | 100% | 90% | 93% | 85% | 100% | 100% | 69% | 64 | 98% | $0.637 | 4.9 s |
| `gpt-5.4-nano` | 98 | 73% | 100% | 78% | 83% | 70% | 98% | 100% | 37% | 53 | 91% | $0.751 | 4.4 s |
| `gpt-4o-mini` | 88 | 70% | 100% | 85% | 91% | 91% | 99% | 100% | 52% | 39 | 85% | $0.754 | 6.9 s |
| `gpt-4.1-mini` | 97 | 77% | 100% | 87% | 99% | 91% | 98% | 99% | 62% | 51 | 96% | $0.978 | 7.9 s |
| `gpt-5.4-mini` | 96 | 81% | 100% | 82% | 89% | 81% | 99% | 100% | 56% | 63 | 92% | $1.288 | 3.8 s |

## Judge

Planted: 92 false claims. Wrong: 12 facts the reviewer called untrue. Weak: 19 true facts failing another check. Good: 89.

| Model | Planted caught | Wrong caught | Weak caught | Good lost | Per 1,000 checked | Median time | Slowest 5% |
|---|---|---|---|---|---|---|---|
| `gpt-6-luna` | 95% | 17% | 74% | 34% | $0.057 | 3.0 s | 4.2 s |
| `gpt-5.6-luna` | 92% | 0% | 42% | 11% | $0.126 | 4.2 s | 4.9 s |
| `gpt-5.4-nano` | 97% | 75% | 95% | 75% | $0.132 | 3.6 s | 4.6 s |
| `gpt-4o-mini` | 75% | 17% | 37% | 17% | $0.070 | 5.8 s | 7.5 s |
| `gpt-4.1-mini` | 85% | 17% | 42% | 11% | $0.195 | 6.3 s | 10.1 s |
| `gpt-5.4-mini` | 100% | 92% | 95% | 88% | $0.455 | 3.0 s | 3.6 s |
| `gpt-6-luna`, low thinking | 97% | 33% | 79% | 25% | $0.067 | 3.4 s | 5.6 s |
| `gpt-5.6-luna`, low thinking | 97% | 8% | 37% | 10% | $0.176 | 7.0 s | 16.7 s |

## Second look

Same labelled facts. This role sees no evidence and checks truth only.

| Model | Planted caught | Wrong caught | Good lost | Per 1,000 checked | Median time | Slowest 5% |
|---|---|---|---|---|---|---|
| `gpt-6.1-terra`, low thinking | 90% | 67% | 6% | $0.273 | 4.2 s | 15.1 s |
| `gpt-6.1-terra` | 95% | 67% | 9% | $0.132 | 2.1 s | 3.3 s |
| `gpt-6-luna` | 74% | 58% | 28% | $0.014 | 1.5 s | 3.1 s |
| `gpt-6-luna`, low thinking | 87% | 42% | 7% | $0.036 | 3.1 s | 5.4 s |
| `gpt-6-luna`, high thinking | 85% | 58% | 6% | $0.109 | 5.1 s | 31.8 s |
| `gpt-5.6-luna`, low thinking | 87% | 42% | 10% | $0.092 | 4.1 s | 9.1 s |
| `gpt-5.4-mini`, low thinking | 79% | 17% | 4% | $0.260 | 2.7 s | 6.1 s |
| `gpt-4.1-mini` | 72% | 33% | 12% | $0.042 | 1.5 s | 2.9 s |

## Limits

- All models and the reviewer come from OpenAI. Labels are model opinions, not hand checks.
- The labelled facts were first written by `gpt-6-luna` and mostly passed by `gpt-5.6-luna`, which favours `gpt-5.6-luna` on "good lost" and counts against it on "wrong caught".
- Each setup ran once. Small gaps between models are not meaningful.
- Several setups ran at the same time, so times include some queueing.
