// Layout arithmetic for the chat scroll area. Pure, so it is tested without a browser.

// Room left above a message that is scrolled to the top of the chat (set as `scroll-margin-top` on the
// message), so the question bubble does not touch the header.
export const MESSAGE_SCROLL_MARGIN = 24;

// How far below the fold the end of the content may be before the "scroll to bottom" arrow is offered.
export const BELOW_FOLD_SLACK = 24;

// A question that was just asked is scrolled to the top of the chat and its answer is written below it. While the
// answer is still short there is nothing under it to scroll against, so the page leaves blank room after it: enough
// for the question (at the top, below its margin) and everything after it to fill the view. `usedHeight` is the
// height from the top of that question to the end of the content. Once the answer fills the view the room is gone.
export function tailSpacerHeight(viewportHeight: number, usedHeight: number): number {
    return Math.max(0, Math.round(viewportHeight - MESSAGE_SCROLL_MARGIN - usedHeight));
}

// Is some of the content hidden below the fold? `contentBottom` is where the last message's content ends (not the
// blank room after it) and `foldBottom` is the bottom edge of the scroll area, both in viewport coordinates.
export function isContentBelowFold(contentBottom: number, foldBottom: number): boolean {
    return contentBottom - foldBottom > BELOW_FOLD_SLACK;
}
