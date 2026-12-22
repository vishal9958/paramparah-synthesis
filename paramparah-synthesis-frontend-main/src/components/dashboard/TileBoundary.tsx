// Keeps one tile that cannot be drawn (odd data, a chart that throws) from taking the whole dashboard down with it:
// the tile says so and the rest of the board carries on. It tries again when the tile's data changes (a refresh).
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

interface TileBoundaryProps {
    // When this changes (new numbers arrived), the tile is drawn again.
    resetKey: unknown;
    children: ReactNode;
}

interface TileBoundaryState {
    failed: boolean;
}

export default class TileBoundary extends Component<TileBoundaryProps, TileBoundaryState> {
    state: TileBoundaryState = { failed: false };

    static getDerivedStateFromError(): TileBoundaryState {
        return { failed: true };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('A dashboard tile could not be drawn:', error, info.componentStack);
    }

    componentDidUpdate(previous: TileBoundaryProps) {
        if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div role="alert" className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-secondary">
                <AlertCircle size={18} aria-hidden="true" />
                <span>This tile couldn't be drawn.</span>
                <span>Open it to see the full answer.</span>
            </div>
        );
    }
}
