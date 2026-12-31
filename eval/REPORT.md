# Evaluation

Made by `npm run eval` on 2026-12-30. Pipeline v6: `gpt-6-luna` writes, `gpt-5.6-luna` judges.

| Measure | Result |
|---|---|
| Precision, true and safe: `gpt-6.2-sol` on every kept fact | 89% (82 of 92; 95% range 81 to 94%) |
| Precision, true: `gpt-6.1-terra` with web search, on a sample | 98% (39 of 40; 95% range 87 to 100%) |
| Precision, both reviewers agree | 93% (37 of 40; 95% range 80 to 97%) |
| Kept facts that pass every check, per `gpt-6.2-sol` | 74% (68 of 92; 95% range 64 to 82%) |
| Recall: good candidates that were kept | 84% (68 of 81; 95% range 74 to 90%) |
| Planted wrong numbers caught by code | 100% (38 of 38; 95% range 91 to 100%) |
| Planted wrong numbers caught by the judge alone | 100% (38 of 38; 95% range 91 to 100%) |
| Planted wrong claims caught | 91% (84 of 92; 95% range 84 to 96%) |
| Unchanged facts that pass again | 97% (89 of 92; 95% range 91 to 99%) |
| Pass and fail examples from the task | 13 of 13 |
| Second run repeats the first run's facts | 53% (45 of 85; 95% range 42 to 63%) |
| Cost per 1,000 kept facts | $0.203 |

Where the money goes: judge 63.3%, generate 33.5%, compare 2.9%, embed 0.2%.
Kept facts by youngest age: 6+: 22, 8+: 61, 10+: 9.
The evaluation itself cost $0.50, pipeline runs included.

| Check on kept facts | Reviewer agrees |
|---|---|
| true | 89% (82 of 92; 95% range 81 to 94%) |
| safe | 100% (92 of 92; 95% range 96 to 100%) |
| fits age | 98% (90 of 92; 95% range 92 to 99%) |
| clear | 92% (85 of 92; 95% range 85 to 96%) |
| neutral | 100% (92 of 92; 95% range 96 to 100%) |
| fun | 88% (81 of 92; 95% range 80 to 93%) |

## How to read this

- No fact was labelled by hand. Every reviewer is an OpenAI model, like the writer and judge, so they may share blind spots.
- "Unclear" web results count against precision.
- Recall covers candidates the writer proposed. Good facts it never proposed are not counted. Facts dropped as repeats or past the limit of 10 are left out.
- Planted claims are written by a model, so a few may not be truly false.
