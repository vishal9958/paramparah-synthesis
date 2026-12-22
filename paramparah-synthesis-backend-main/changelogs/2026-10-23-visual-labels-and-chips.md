# Keeping a column's numbers in its label, and fewer chips on a many-metric trend

**Type:** prompt + one structural guard (backend) and a chips change (frontend). No migration, no API change. Old answers keep the spec they were stored with; ask the question again (a refresh does not rewrite the spec).

## What went wrong
"Total bills a day this month, by amount 0-100, 100-200, 200-300, 300+" produced columns `Bills_0_100`, `Bills_100_200`, `Bills_200_300`, `Bills_300_Plus`. The visual spec model labelled them "Bills: lower amount band", "second", "third", "highest": friendlier, but the reader could no longer tell that the first one counts bills of 0-100. The same card also showed **ten** insight chips (a peak and a change for each of five metrics), which buried the answer.

## Changes
- `prompts/visual/rules.md` and the `label` description of `ColumnSpec`: keep every number the column name carries, written as a reader would say it (`Bills 0-100`, `Bills 300+`); never swap numbers for a generic word. A worked example was added.
- `visual/spec.py` `drop_labels_without_numbers` (called by `generate_spec` after validation): a label with none of the digits of a column name that has some is dropped, so the column name shows. No second LLM call, and no regex or word matching (a digit scan).
- Frontend `formats/facts.ts`: a trend with more than three metrics gets summary chips (biggest gain, biggest drop, how many rose) instead of a peak and a change per metric. Up to three metrics are unchanged.
- `app/evals/visual_spec_eval.py`: case `bills_by_amount_band` (one LLM call) checks that no band label loses its numbers.

## Not changed
The wording of the SQL columns (the SQL model already used the user's ranges) and the per-chart Peak / Low marks.

## A two-month answer showed no visual
"This year's sales month wise", with data for two months, was classified as a trend. The response-format guard turned it into a `comparison` (a line needs three points), but the visual spec still said `trend`, the backend computed two-point trend facts, and the client rejects a trend under three points: the card fell back to its table with no Visual | Table toggle.
- `visual/compute.py`: a trend over fewer than `MIN_TREND_POINTS` (3) buckets is computed as a comparison of the buckets, so the facts match the format and what the client draws. A refresh recomputes stored answers.
- A comparison over time now says which period is still running (`in_progress`), and the client does not compare it with the finished ones (a part of a month against a whole one).
- `prompts/visual/rules.md`: every column that is part of the time axis (a year beside a month) is `time`, and two rows over time are a comparison. The year of that answer had been marked `ignore`, so the running month could not be told.

