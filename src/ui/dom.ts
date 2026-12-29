// Tiny DOM helpers for the menu and lobby panels. Text always goes in through textContent.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * The column at the top of the picture for what one reads while driving: one line under the other, so they never lie on each other,
 * however long they get. `else_`: where it goes on a page without one.
 */
export const topLines = (else_: HTMLElement): HTMLElement => document.getElementById?.('top') ?? else_;

export function button(text: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** The head of a panel: a road sign with its title and a line below. */
export function signHead(title: HTMLElement, line: HTMLElement): HTMLDivElement {
  const sign = el('div', 'sign');
  sign.append(title, line);
  return sign;
}

/** Drop focus from a panel that is going away, so Enter can't press its buttons mid-drive. */
export function blurInside(panel: HTMLElement): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && panel.contains(active)) active.blur();
}

/** R means "again" to the game, also while a button of this panel has the focus: hand the key on. */
export function letRThrough(panel: HTMLElement): void {
  panel.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') blurInside(panel);
  });
}

/**
 * For a panel that opens by itself over the game with a button focused: a key already held down (Space is
 * the handbrake) neither repeats into that button nor presses it when it is let go. Only a key pressed after
 * focus came into the panel counts.
 */
export function ignoreHeldKeys(panel: HTMLElement): void {
  const pressed = new Set<string>();
  const presses = (e: KeyboardEvent) => e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter';
  panel.addEventListener('focusin', (e) => {
    const from = e.relatedTarget as Node | null;
    if (!from || !panel.contains(from)) pressed.clear();
  });
  panel.addEventListener('keydown', (e) => {
    if (!presses(e)) return;
    if (!e.repeat) pressed.add(e.code);
    else if (!pressed.has(e.code)) e.preventDefault();
  });
  panel.addEventListener('keyup', (e) => {
    if (presses(e) && !pressed.delete(e.code)) e.preventDefault();
  });
}

/** Keep typing inside an input away from the game's key handling (it listens on window). */
export function isolateKeys(input: HTMLElement): void {
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('keyup', (e) => e.stopPropagation());
}
