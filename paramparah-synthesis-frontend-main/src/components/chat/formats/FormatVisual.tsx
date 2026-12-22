import React from 'react';
import { highlightsFromFacts, type Facts } from './facts';
import DeltaCards from './DeltaCards';
import GroupedBars from './GroupedBars';
import HighlightChips from './HighlightChips';
import Leaderboard from './Leaderboard';
import OverlayTrendView from './OverlayTrendView';
import ShareBars from './ShareBars';
import { ACCENT } from './theme';
import StatTiles from './StatTiles';
import TrendView from './TrendView';

interface FormatVisualProps {
    facts: Facts;
    // Switches the card to its table; lets the note about undrawn metrics point at it.
    onShowTable?: () => void;
}

function Body({ facts }: { facts: Facts }): React.ReactElement | null {
    switch (facts.format) {
        case 'answer': return <StatTiles facts={facts} />;
        case 'ranking': return <Leaderboard facts={facts} />;
        case 'trend': return facts.layout === 'overlay' ? <OverlayTrendView facts={facts} /> : <TrendView facts={facts} />;
        case 'comparison': return facts.layout === 'grouped' ? <GroupedBars facts={facts} /> : <DeltaCards facts={facts} />;
        case 'breakdown': return <ShareBars facts={facts} />;
        case 'listing': return null;
    }
}

/**
 * The body of a data answer's card, chosen by its response format: a stat tile for a single figure,
 * a leaderboard for a ranking, a trend line, delta cards for a comparison, share bars for a
 * breakdown — with a row of highlight chips on top. A listing has no visual, only its row-count chip.
 * The card around it (title, Visual | Table toggle, actions) is `FormatCard`.
 */
const FormatVisual: React.FC<FormatVisualProps> = ({ facts, onShowTable }) => {
    const highlights = highlightsFromFacts(facts);

    if (facts.format === 'listing') {
        return <HighlightChips highlights={highlights} className="mb-3" />;
    }

    // Metric columns the result has but this visual does not draw: say so, instead of leaving them out silently.
    const omitted = 'omitted_metrics' in facts ? facts.omitted_metrics ?? [] : [];

    return (
        <div>
            <HighlightChips highlights={highlights} className="mb-4" />
            <Body facts={facts} />
            {omitted.length > 0 && (
                <p className="mt-4 border-t border-default pt-3 text-xs text-secondary">
                    Not drawn here: <span className="font-medium text-primary">{omitted.join(', ')}</span>.{' '}
                    {onShowTable ? (
                        <button
                            type="button" onClick={onShowTable}
                            className={`cursor-pointer font-medium text-primary underline underline-offset-2 ${ACCENT.linkHover}`}
                        >
                            Show it in the Table
                        </button>
                    ) : 'It is in the table'}
                    .
                </p>
            )}
        </div>
    );
};

export default FormatVisual;
