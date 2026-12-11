// Tiny DOM helpers for the menu and lobby panels. Text always goes in through textContent.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function button(text: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** Drop focus from a panel that is going away, so Enter can't press its buttons mid-drive. */
export function blurInside(panel: HTMLElement): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && panel.contains(active)) active.blur();
}

/** Keep typing inside an input away from the game's key handling (it listens on window). */
export function isolateKeys(input: HTMLElement): void {
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('keyup', (e) => e.stopPropagation());
}
