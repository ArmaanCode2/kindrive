// "Your car" (P6): the three cars as a row of buttons, in the start menu and in the lobby. It is the same choice as
// in the settings (one store), so both rows and the dialog always agree. The row is built once and only its state
// changes: keyboard focus stays where it is.
import type { SettingsStore } from '../game/settings';
import { CAR_IDS, CARS, type CarId } from '../vehicle/cars';
import { button, el } from './dom';

export function carPicker(store: SettingsStore): HTMLDivElement {
  const root = el('div', 'car-picker');
  const title = el('div', 'role-title', 'Your car');
  const row = el('div', 'role-seats');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Your car');
  const buttons = new Map<CarId, HTMLButtonElement>();
  for (const id of CAR_IDS) {
    const b = button(CARS[id].label, 'btn role-choice', () => store.update({ driving: { car: id } }));
    b.dataset.act = `car-${id}`;
    buttons.set(id, b);
    row.append(b);
  }
  const show = () => {
    for (const [id, b] of buttons) {
      const on = store.get().driving.car === id;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  store.subscribe(show);
  show();
  root.append(title, row);
  return root;
}
