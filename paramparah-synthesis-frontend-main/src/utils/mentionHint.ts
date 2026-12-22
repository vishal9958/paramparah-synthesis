// The hint under the chat input, "Type @ to mention A, B and C": built from the names the semantic layer offers for
// @-mentions, so nothing about this workspace is written into the page. Null when there is nothing to mention.
export function mentionHintText(labels: readonly string[], locale?: string): string | null {
    const names = [...new Set(labels.map((label) => label.trim()).filter(Boolean))];
    if (names.length === 0) return null;
    return `to mention ${new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names)}`;
}
