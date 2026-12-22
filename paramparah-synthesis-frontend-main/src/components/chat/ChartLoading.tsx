// A chart-shaped skeleton (an "equalizer" of bars pulsing at staggered offsets)
// instead of a generic spinner — reads as "a chart is being built" at a glance,
// shown while `chart_data` hasn't arrived yet but `generating_chart` has fired.
const BAR_HEIGHTS = [40, 65, 45, 80, 55, 70, 35];

const ChartLoading = () => (
    <div className="rounded-xl border border-default bg-card px-5 py-6">
        <div className="flex items-end justify-center gap-2.5 h-28">
            {BAR_HEIGHTS.map((height, i) => (
                <div
                    key={i}
                    className="w-6 sm:w-8 rounded-t-md bg-gradient-to-t from-cogitx-purple to-cogitx-purple-300 animate-pulse"
                    style={{
                        height: `${height}%`,
                        animationDelay: `${i * 120}ms`,
                        animationDuration: '1.1s',
                    }}
                />
            ))}
        </div>
        <div className="flex items-center justify-center gap-2 mt-4">
            <span className="w-1.5 h-1.5 rounded-full bg-cogitx-purple animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-cogitx-purple animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-cogitx-purple animate-bounce" style={{ animationDelay: '300ms' }} />
            <p className="text-xs font-medium text-secondary ml-1">Building your chart…</p>
        </div>
    </div>
);

export default ChartLoading;
