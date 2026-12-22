// Public API of the facts visuals (see README.md). Everything a host application needs:
// read the facts, draw them, and (optionally) show the highlight chips on their own.
export { default as FormatVisual } from './FormatVisual';
export { default as HighlightChips } from './HighlightChips';
export {
    FACTS_VERSION, FACTS_VERSIONS, formatChange, formatFactValue, formatPct, formatSigned, highlightsFromFacts, isCostLike, metricLabel, polarityOf, readFacts, toneOf,
} from './facts';
export type {
    AnswerFacts, BreakdownFacts, ComparisonFacts, FactKind, FactMetric, Facts, Highlight, ListingFacts, OverlayTrendFacts, Polarity, RankingFacts, TrendFacts,
} from './facts';
