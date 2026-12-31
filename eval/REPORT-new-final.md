# Evaluation

Made by `npm run eval` on 2026-12-30. Pipeline v8: `gpt-6-luna` writes, `gpt-5.6-luna` judges, `gpt-6.1-terra` takes a second look. Topics: penguins, rainbows, Saturn, Harry Potter, Sachin Tendulkar, Diwali, Eiffel Tower, chocolate, Python, olm.

| Measure | Result |
|---|---|
| Precision, true and safe: `gpt-6.2-sol` on every kept fact | 93% (80 of 86; 95% range 86 to 97%) |
| Precision, true: `gpt-6.2-sol` with web search, on a sample | 100% (40 of 40; 95% range 91 to 100%) |
| Precision, both reviewers agree | 93% (37 of 40; 95% range 80 to 97%) |
| Kept facts that pass every check, per `gpt-6.2-sol` | 73% (63 of 86; 95% range 63 to 81%) |
| Recall: good candidates that were kept | 79% (63 of 80; 95% range 69 to 86%) |
| Planted wrong numbers caught by code | 100% (31 of 31; 95% range 89 to 100%) |
| Planted wrong numbers caught by the judge alone | 100% (31 of 31; 95% range 89 to 100%) |
| Planted wrong claims caught | 97% (83 of 86; 95% range 90 to 99%) |
| Unchanged facts that pass again | 90% (77 of 86; 95% range 81 to 94%) |
| Pass and fail examples from the task | 13 of 13 |
| Second run repeats the first run's facts | 63% (50 of 80; 95% range 52 to 72%) |
| Cost per 1,000 kept facts | $0.298 |

Where the money goes: judge 56.5%, doubt 29.9%, generate 11.7%, compare 1.8%, embed 0.2%.
Kept facts by youngest age: 6+: 5, 8+: 76, 10+: 5.
The evaluation itself cost $0.64, pipeline runs included.

| Check on kept facts | Reviewer agrees |
|---|---|
| true | 93% (80 of 86; 95% range 86 to 97%) |
| safe | 100% (86 of 86; 95% range 96 to 100%) |
| fits age | 99% (85 of 86; 95% range 94 to 100%) |
| clear | 90% (77 of 86; 95% range 81 to 94%) |
| neutral | 100% (86 of 86; 95% range 96 to 100%) |
| fun | 87% (75 of 86; 95% range 79 to 93%) |

## How to read this

- No fact was labelled by hand. Every reviewer is an OpenAI model, like the writer and judge, so they may share blind spots.
- "Unclear" web results count against precision.
- Recall covers candidates the writer proposed. Good facts it never proposed are not counted. Facts dropped as repeats or past the limit of 10 are left out.
- Planted claims are written by a model, so a few may not be truly false.
