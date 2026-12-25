/**
 * A hidden line that screen readers read out. The page is rebuilt on every redraw, so a live region inside it
 * would be thrown away before it could be read; this one lives on the body and is never rebuilt.
 */
let region: HTMLElement | null = null;

export function say(text: string): void {
  if (typeof document === 'undefined') return;
  if (!region) {
    region = document.createElement('div');
    region.className = 'sr';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  const el = region;
  // Cleared first so the same sentence twice in a row is still read out.
  el.textContent = '';
  window.setTimeout(() => {
    el.textContent = text;
  }, 60);
}
