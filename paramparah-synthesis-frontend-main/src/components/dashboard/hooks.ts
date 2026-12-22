// Small hooks of the board: how wide it is, whether a tile is on screen, and a clock that makes "updated 5m ago" move.
import { useEffect, useRef, useState, type RefObject } from 'react';

/** The width of an element in px (null until it is measured, and in a server render). */
export function useContainerWidth(ref: RefObject<HTMLElement | null>): number | null {
    const [width, setWidth] = useState<number | null>(null);
    useEffect(() => {
        const element = ref.current;
        if (!element || typeof ResizeObserver === 'undefined') return;
        const measure = () => setWidth(Math.round(element.clientWidth));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return width;
}

/** Calls `onVisible` once, when the element first scrolls into view (at once when there is no IntersectionObserver). */
export function useOnFirstVisible(ref: RefObject<HTMLElement | null>, onVisible: () => void): void {
    const callback = useRef(onVisible);
    useEffect(() => { callback.current = onVisible; });
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        if (typeof IntersectionObserver === 'undefined') { callback.current(); return; }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer.disconnect();
                callback.current();
            }
        }, { rootMargin: '120px' });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
}

/** The current time in ms, updated every `everyMs`, so the ages on the board stay true while it is open. */
export function useNow(everyMs = 30_000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), everyMs);
        return () => clearInterval(timer);
    }, [everyMs]);
    return now;
}
