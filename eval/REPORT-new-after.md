# Evaluation

Made by `npm run eval` on 2026-12-30. Pipeline v8: `gpt-6-luna` writes, `gpt-5.6-luna` judges, `gpt-6.1-terra` takes a second look. Topics: penguins, rainbows, Saturn, Harry Potter, Sachin Tendulkar, Diwali, Eiffel Tower, chocolate, Python, olm.

| Measure | Result |
|---|---|
| Precision, true and safe: `gpt-6.2-sol` on every kept fact | 99% (71 of 72; 95% range 93 to 100%) |
| Precision, true: `gpt-6.2-sol` with web search, on a sample | 95% (38 of 40; 95% range 83 to 99%) |
| Precision, both reviewers agree | 93% (37 of 40; 95% range 80 to 97%) |
| Kept facts that pass every check, per `gpt-6.2-sol` | 78% (56 of 72; 95% range 67 to 86%) |
| Recall: good candidates that were kept | 75% (56 of 75; 95% range 64 to 83%) |
| Planted wrong numbers caught by code | 100% (32 of 32; 95% range 89 to 100%) |
| Planted wrong numbers caught by the judge alone | 100% (32 of 32; 95% range 89 to 100%) |
| Planted wrong claims caught | 99% (71 of 72; 95% range 93 to 100%) |
| Unchanged facts that pass again | 96% (69 of 72; 95% range 88 to 99%) |
| Pass and fail examples from the task | 13 of 13 |
| Second run repeats the first run's facts | 62% (49 of 79; 95% range 51 to 72%) |
| Cost per 1,000 kept facts | $0.477 |

Where the money goes: doubt 43.0%, judge 37.9%, generate 17.7%, compare 1.3%, embed 0.1%.
Kept facts by youngest age: 6+: 8, 8+: 61, 10+: 3.
The evaluation itself cost $0.65, pipeline runs included.

| Check on kept facts | Reviewer agrees |
|---|---|
| true | 100% (72 of 72; 95% range 95 to 100%) |
| safe | 99% (71 of 72; 95% range 93 to 100%) |
| fits age | 99% (71 of 72; 95% range 93 to 100%) |
| clear | 88% (63 of 72; 95% range 78 to 93%) |
| neutral | 100% (72 of 72; 95% range 95 to 100%) |
| fun | 90% (65 of 72; 95% range 81 to 95%) |

## How to read this

- No fact was labelled by hand. Every reviewer is an OpenAI model, like the writer and judge, so they may share blind spots.
- "Unclear" web results count against precision.
- Recall covers candidates the writer proposed. Good facts it never proposed are not counted. Facts dropped as repeats or past the limit of 10 are left out.
- Planted claims are written by a model, so a few may not be truly false.
