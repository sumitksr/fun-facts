# Evaluation

Made by `npm run eval` on 2026-12-30. Pipeline v6: `gpt-6-luna` writes, `gpt-5.6-luna` judges. Topics: penguins, rainbows, Saturn, Harry Potter, Sachin Tendulkar, Diwali, Eiffel Tower, chocolate, Python, olm.

| Measure | Result |
|---|---|
| Precision, true and safe: `gpt-6.2-sol` on every kept fact | 90% (88 of 98; 95% range 82 to 94%) |
| Precision, true: `gpt-6.1-terra` with web search, on a sample | 95% (38 of 40; 95% range 83 to 99%) |
| Precision, both reviewers agree | 90% (36 of 40; 95% range 77 to 96%) |
| Kept facts that pass every check, per `gpt-6.2-sol` | 72% (71 of 98; 95% range 63 to 80%) |
| Recall: good candidates that were kept | 95% (71 of 75; 95% range 87 to 98%) |
| Planted wrong numbers caught by code | 98% (45 of 46; 95% range 89 to 100%) |
| Planted wrong numbers caught by the judge alone | 100% (46 of 46; 95% range 92 to 100%) |
| Planted wrong claims caught | 93% (91 of 98; 95% range 86 to 96%) |
| Unchanged facts that pass again | 95% (93 of 98; 95% range 89 to 98%) |
| Pass and fail examples from the task | 13 of 13 |
| Second run repeats the first run's facts | 60% (58 of 96; 95% range 50 to 70%) |
| Cost per 1,000 kept facts | $0.199 |

Where the money goes: judge 63.4%, generate 33.8%, compare 2.6%, embed 0.2%.
Kept facts by youngest age: 6+: 14, 8+: 79, 10+: 5.
The evaluation itself cost $0.47, pipeline runs included.

| Check on kept facts | Reviewer agrees |
|---|---|
| true | 90% (88 of 98; 95% range 82 to 94%) |
| safe | 100% (98 of 98; 95% range 96 to 100%) |
| fits age | 96% (94 of 98; 95% range 90 to 98%) |
| clear | 91% (89 of 98; 95% range 83 to 95%) |
| neutral | 100% (98 of 98; 95% range 96 to 100%) |
| fun | 86% (84 of 98; 95% range 77 to 91%) |

## How to read this

- No fact was labelled by hand. Every reviewer is an OpenAI model, like the writer and judge, so they may share blind spots.
- "Unclear" web results count against precision.
- Recall covers candidates the writer proposed. Good facts it never proposed are not counted. Facts dropped as repeats or past the limit of 10 are left out.
- Planted claims are written by a model, so a few may not be truly false.
