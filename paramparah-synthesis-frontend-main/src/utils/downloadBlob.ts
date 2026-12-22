// Shared by any feature that needs to trigger a browser file download (chart
// CSV/JSON/image export, PPT deck download) instead of each reimplementing the
// blob → object URL → anchor click → revoke dance independently.
export function downloadBlob(content: string | Blob, type: string, filename: string): void {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

export function base64ToBlob(base64: string, type: string): Blob {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type });
}
