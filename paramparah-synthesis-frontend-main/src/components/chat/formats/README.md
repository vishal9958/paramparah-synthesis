# Facts visuals (portable core)

Turns a data answer's **facts** (exact numbers computed by the backend) into a purpose-built visual:
stat tiles, leaderboard, trend lines, a trend over periods (this year against last), delta cards,
grouped bars, share bars, plus a row of highlight chips. This folder is self-contained: copy it into
another React application and it works the same way. A test (`portability.test.ts`) fails if it starts
to depend on anything outside it.

```
backend  response_facts.build_facts(...)  ->  chart_data.facts  ->  readFacts()  ->  <FormatVisual facts={...} />
```

## What is in the core (this folder)

| file | role |
|---|---|
| `facts.ts` | the payload types, `readFacts` (validates every shape; a missing or malformed payload is `undefined`), `highlightsFromFacts` (the chips), formatting helpers |
| `FormatVisual.tsx` | picks the visual for the facts: **the one component to render** |
| `StatTiles`, `Leaderboard`, `TrendView`, `OverlayTrendView`, `DeltaCards`, `GroupedBars`, `ShareBars`, `HighlightChips` | the visuals |
| `index.ts` | the public API |
| `fixtures.ts` + `*.test.ts` | exact backend output for every shape, and the tests |

Not in the core, by design: the card around it (title, Visual / Table toggle, Pin / Save / Export), the
table, the stores and the endpoints. This application's lives in `../answerCard/` (`FormatCard`,
`FormatActions`); another application writes its own around `<FormatVisual>`.

## The ports: the only things to change when moving it

1. **Theme: `theme.ts`.** Every brand colour: the accent classes (`ACCENT`, `TONE_CLASSES.info`) and the hex
   colours used inside the SVG charts (`ACCENT_HEX`, `SERIES_COLORS`, `TIME_RAMP`, ...). Edit this file only.
   The rest of the styling is neutral surface classes your theme must define (Tailwind, or equivalent CSS):
   `bg-card bg-secondary bg-hover border-default text-primary text-secondary`, and the CSS variables
   `--bg-card --border-color --text-primary --text-secondary` (used inside the SVG).
2. **Number formatting: `formatAdapter.ts`.** The one file that reaches the host. Here it is the
   application's own formatter (rupees, lakh / crore). For another market, replace its body with
   `export { formatNumber, formatKeyLabel } from './genericFormat';` (a dependency-free formatter:
   `$1.5M`, `24.0%`; change `CURRENCY_SYMBOL` and `LOCALE` in it) or with your own, same two signatures.
3. **Time period conventions: only for answers stored under facts version 1.** Version 2 facts (the
   visual-spec pipeline, `app/services/visual/`) arrive with clean labels, the axis `grain` and a `polarity` per
   measure, so nothing is guessed from text. The version 1 fallbacks that remain, for old stored answers only:
   `YEAR_WORD` in `facts.ts` (a leading year or fiscal-year label that every label of an axis repeats is dropped:
   `2026`, `FY-26`) and `MONTH_WORD` in `overlayHelpers.ts` (English month names, when no `grain` is given). On the
   backend a port needs no list of rate words or fiscal-year columns any more: the spec says what each column is.
4. **Vocabulary: only for answers stored under facts version 1.** `COST_LIKE` in `facts.ts`: for facts without a
   `polarity`, measures whose name looks like a cost (cost, expense, refund ...) get a neutral colour instead of
   green. Version 2 facts carry `polarity` (`higher_better | lower_better | neutral`) per measure, decided by the
   spec's author, and `toneOf` uses it (a drop in a `lower_better` measure is good news).

## What the host must provide

- `chart_data.facts`, built on the backend by `compute_facts(spec, rows, ctx)` in `app/services/visual/` (stdlib
  only; pure: the rows, a validated `VisualSpec` that says what every column means, and the host's "now"). Missing
  or invalid facts -> `readFacts` returns `undefined` -> show the table / whatever you showed before. Version 1
  facts (`app/services/legacy/response_facts.py`, frozen) are still read, for answers stored earlier.
- Dependencies: `react`, `recharts` (3.x), `lucide-react`, and Tailwind-style utility classes.
- A card around the visual (optional but usual): a title, a way to the table, actions. The visual draws
  inside whatever container you give it and is responsive (checked down to 375 px).

## Porting checklist

1. Copy this folder, and `app/services/visual/` (+ `app/prompts/visual/`) on the backend.
2. Edit the ports above (`theme.ts`, `formatAdapter.ts`); on the backend only the host's `now` / current-period label.
3. Have the backend build the snapshot with `render_visual(...)` (the facts are its `facts` key).
4. Render `<FormatVisual facts={readFacts(chartData)} />` when `readFacts` returns something.
5. Run `npx vitest run src/.../formats`. The render tests assert this application's formatter output
   (rupees, `2.73 L`): update those strings, or look at `genericAdapter.render.test.ts` for what the
   generic formatter produces. `portability.test.ts` must stay green.

## Contract notes

- Facts are versioned (`version: 1`); `readFacts` rejects any other version, so an old UI never draws a
  newer payload wrongly.
- Colour is never the only signal: every up/down tone also carries an arrow and the number as text.
- Green / red is used only for a change over time in a measure that is not cost-like; comparisons between
  entities stay neutral.
- A percentage measure changes in percentage points ("+0.5 pts"), not as a percent of a percent.
