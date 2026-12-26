// "How long should this browser remember you?" Asked once, over the start menu: everybody who has not chosen yet, new players and old ones.
// The same choice stands in the settings under Display. A native <dialog> like the settings: the page behind is inert, focus stays inside.
// Closed without a choice (Esc): nothing is saved, and the next visit asks again.
import { DEFAULT_KEEP, KEEPS, type Keep, type Keeper } from '../../game/keep';
import { button, el } from '../dom';

/** The list to choose from, showing `value`. */
export function keepSelect(value: Keep, onPick?: (keep: Keep) => void): HTMLSelectElement {
  const select = el('select', 'input keep-select');
  select.dataset.act = 'keep';
  for (const k of KEEPS) {
    const o = el('option', '', k.label);
    o.value = k.id;
    select.append(o);
  }
  select.value = value;
  select.addEventListener('change', () => onPick?.(select.value as Keep));
  return select;
}

/** `onOpenChange`: the game takes no input while it is open. */
export function askKeep(root: HTMLElement, keeper: Keeper, onOpenChange: (open: boolean) => void): void {
  const dialog = el('dialog', 'keep'), title = el('h2', 'keep-title', 'How long should this browser remember you?');
  title.id = 'kd-keep-title';
  const text = el('p', 'keep-text', 'KinDrive saves your name, settings, cars and records in this browser only, so they are here when you come back. If you have not played for the time you pick, they are deleted.');
  text.id = 'kd-keep-text';
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.setAttribute('aria-describedby', text.id);
  const label = el('label', 'field keep-field'), select = keepSelect(DEFAULT_KEEP);
  label.append(el('span', 'field-label', 'Delete my data after'), select);
  const save = button('Save', 'btn primary', () => { keeper.choose(select.value as Keep); dialog.close(); });
  save.dataset.act = 'keep-save';
  dialog.append(title, text, label, el('p', 'keep-hint', 'You can change this at any time in the settings, under Display.'), save);
  // Letters and arrows pick an entry here, they do not drive. (Not letting a key go: one held as this opened must be let go in the game, too.)
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => { dialog.remove(); onOpenChange(false); });
  root.append(dialog);
  dialog.showModal();
  select.focus();
  onOpenChange(true);
}
