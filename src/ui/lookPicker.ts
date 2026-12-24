// "Your driver": who sits at the wheel, in the start menu, in the lobby and in the settings; and the small portraits beside the
// names of the players. The portraits are pictures of our own models (tools/models/bakePerson.mjs).
import { CHARACTERS_ON, LOOK_IDS, LOOK_NAME, type LookId } from '../game/characters';
import type { SettingsStore } from '../game/settings';
import { button, el } from './dom';

const PICTURE: Readonly<Record<LookId, string>> = {
  driver: new URL('./portraits/driver.webp', import.meta.url).href,
  jett: new URL('./portraits/jett.webp', import.meta.url).href,
  neon: new URL('./portraits/neon.webp', import.meta.url).href,
  iso: new URL('./portraits/iso.webp', import.meta.url).href,
  sage: new URL('./portraits/sage.webp', import.meta.url).href,
  gekko: new URL('./portraits/gekko.webp', import.meta.url).href,
};

/** The portrait of a player beside their name; without characters there is none. */
export function portrait(look: LookId, name = 'portrait'): HTMLElement | null {
  if (!CHARACTERS_ON) return null;
  const img = el('img', name);
  img.src = PICTURE[look];
  img.alt = ''; // (the name stands beside it)
  img.title = LOOK_NAME[look];
  img.draggable = false;
  return img;
}

/** With its heading; null while characters are switched off. */
export function lookPicker(store: SettingsStore): HTMLElement | null {
  if (!CHARACTERS_ON) return null;
  const root = el('div', 'car-picker');
  root.append(el('div', 'role-title', 'Your driver'), lookButtons(store));
  return root;
}

/** The buttons alone. */
export function lookButtons(store: SettingsStore): HTMLDivElement {
  const row = el('div', 'look-row'), all = new Map<LookId, HTMLButtonElement>();
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Your driver');
  for (const id of LOOK_IDS) {
    const b = button('', 'btn look-choice', () => store.update({ driving: { look: id } }));
    b.dataset.act = `look-${id}`;
    b.append(portrait(id, 'look-picture')!, el('span', 'look-name', LOOK_NAME[id]));
    all.set(id, b);
    row.append(b);
  }
  const show = (): void => { const now = store.get().driving.look; for (const [id, b] of all) { b.classList.toggle('selected', id === now); b.setAttribute('aria-pressed', String(id === now)); } };
  store.subscribe(show);
  show();
  return row;
}
