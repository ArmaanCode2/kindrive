// "Your car" (P6): one button for each kind of car, in the start menu, in the lobby and in the settings. Where a kind has more than
// one car, its button has a small arrow and opens a list to choose from; the car picked there last is the one that button stands
// for from then on. It is the same choice everywhere (one store). The rows are built once and only their state changes: keyboard
// focus stays where it is.
import type { SettingsStore } from '../game/settings';
import { CARS, carsOf, CATEGORY_IDS, CATEGORY_LABEL, type CarId, type Category } from '../vehicle/cars';
import { button, el } from './dom';
import { lookPicker } from './lookPicker';

export function carPicker(store: SettingsStore): HTMLDivElement {
  const root = el('div', 'car-picker');
  root.append(el('div', 'role-title', 'Your car'), carButtons(store));
  return root;
}

/** Your car, and who drives it. */
export function driverPickers(store: SettingsStore): HTMLDivElement {
  const root = el('div', 'pickers'), look = lookPicker(store);
  root.append(carPicker(store), ...(look ? [look] : []));
  return root;
}

/** For a panel that goes: an open list in it would lie over the panel again as soon as that comes back. */
export function closeLists(panel: HTMLElement): void {
  for (const l of panel.querySelectorAll<HTMLElement>('.car-list:popover-open')) l.hidePopover();
}

/** The buttons alone. */
export function carButtons(store: SettingsStore): HTMLDivElement {
  const row = el('div', 'role-seats car-row');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Your car');
  const shows: (() => void)[] = [], pick = (id: CarId): void => store.update({ driving: { car: id } });
  for (const category of CATEGORY_IDS) {
    const cars = carsOf(category), standing = (): CarId => store.get().driving.garage[category];
    const b = button('', 'btn role-choice car-choice', () => {}), name = el('span', 'car-name');
    b.dataset.act = `car-${category}`;
    b.append(el('span', 'car-kind', CATEGORY_LABEL[category]), name);
    const list = cars.length > 1 ? carList(category, cars, b, pick) : null;
    b.addEventListener('click', () => {
      if (list && store.get().driving.car === standing()) { list.toggle(); return; }
      pick(standing()); // (the first press takes the car, the next one opens the list)
      list?.open();
    });
    shows.push(() => {
      const on = CARS[store.get().driving.car].category === category, id = standing();
      b.classList.toggle('selected', on);
      if (!list) b.setAttribute('aria-pressed', String(on));
      name.textContent = CARS[id].name;
      b.setAttribute('aria-label', `${CATEGORY_LABEL[category]}: ${CARS[id].name}${on ? ', chosen' : ''}`);
      list?.show(store.get().driving.car);
    });
    row.append(b);
    if (list) row.append(list.root);
  }
  const show = (): void => { for (const s of shows) s(); };
  store.subscribe(show);
  show();
  return row;
}

interface CarList { root: HTMLDivElement; open(): void; toggle(): void; show(car: CarId): void }
/** The list a button opens: below it, or above where there is no room. Arrow keys, Enter, Escape, a tap beside it. */
function carList(category: Category, cars: readonly CarId[], from: HTMLButtonElement, pick: (id: CarId) => void): CarList {
  const root = el('div', 'car-list'), items = new Map<CarId, HTMLButtonElement>();
  root.popover = 'auto'; // over everything, and gone when one taps beside it
  root.setAttribute('role', 'menu');
  root.setAttribute('aria-label', CATEGORY_LABEL[category]);
  from.classList.add('has-list');
  from.setAttribute('aria-haspopup', 'menu');
  from.setAttribute('aria-expanded', 'false');
  let openNow = false, pressedOpen = false;
  const close = (): void => { if (openNow) root.hidePopover(); };
  for (const id of cars) {
    const b = button(CARS[id].name, 'car-item', () => { pick(id); close(); from.focus(); });
    b.setAttribute('role', 'menuitemradio');
    b.dataset.act = `car-${id}`;
    items.set(id, b);
    root.append(b);
  }
  const all = [...items.values()], open = (): void => {
    if (openNow) return;
    root.showPopover();
    const at = from.getBoundingClientRect(), high = root.offsetHeight, below = at.bottom + 6 + high <= innerHeight;
    root.style.width = `${Math.max(at.width, 132)}px`;
    root.style.left = `${Math.min(at.left, innerWidth - Math.max(at.width, 132) - 8)}px`;
    root.style.top = `${below ? at.bottom + 6 : Math.max(8, at.top - 6 - high)}px`; // (a phone that lies down is no higher than the longest list: there it lies over the button)
    (all.find((b) => b.getAttribute('aria-checked') === 'true') ?? all[0]).focus();
  };
  root.addEventListener('toggle', (e) => {
    openNow = (e as ToggleEvent).newState === 'open';
    from.setAttribute('aria-expanded', String(openNow));
  });
  root.addEventListener('keydown', (e) => {
    const i = all.indexOf(document.activeElement as HTMLButtonElement), to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to !== null) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); from.focus(); }
    if (e.key === 'Tab') close();
    e.stopPropagation(); // these keys do not steer or leave the menu
  });
  from.addEventListener('pointerdown', () => { pressedOpen = openNow; });
  from.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); open(); } });
  return {
    root, open,
    // (A press on the button while the list is open has closed it already, as a tap beside it.)
    toggle: () => { if (openNow || pressedOpen) close(); else open(); pressedOpen = false; },
    show: (car) => { for (const [id, b] of items) b.setAttribute('aria-checked', String(id === car)); },
  };
}
