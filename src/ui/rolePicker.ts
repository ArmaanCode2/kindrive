// The role picker (P3), shared by the lobby screens and the in-run menu: "Drive my own car" (lobby) or
// "Drive next run" (during a run), "Ride with <name>" with that car's three seats (taken seats greyed
// and named), and "Spectate". Renders RoleChoices from lobbyState.ts; player text via textContent only.
import type { PlayerRole, SeatRef } from '../net/protocol';
import { button, el } from './dom';
import type { RoleChoices } from './lobbyState';

export interface RolePickerActions {
  chooseRole(role: PlayerRole, seat?: SeatRef): void;
}

function choice(text: string, selected: boolean, onClick: () => void, act: string): HTMLButtonElement {
  const b = button(text, selected ? 'btn role-choice selected' : 'btn role-choice', onClick);
  b.dataset.act = act;
  b.setAttribute('aria-pressed', String(selected));
  return b;
}

/** Which control a button is (the same across rebuilds): its action, and car and seat for seats. */
function controlKey(b: HTMLElement): string {
  return `${b.dataset.act ?? ''}|${b.dataset.car ?? ''}|${b.dataset.seat ?? ''}`;
}

/** What each container shows now. */
const shown = new WeakMap<HTMLElement, string>();

/**
 * Fill `container` with the choices. `running`: mid-run wording (seats in cars on the road). It is rebuilt only when they
 * change (a press on a button that is replaced meanwhile would be lost); keyboard focus stays on the same control (or the
 * first one left, if that one is gone or now taken), and nothing scrolls.
 */
export function renderRolePicker(container: HTMLElement, c: RoleChoices, actions: RolePickerActions, running: boolean): void {
  const key = JSON.stringify([c, running]);
  if (shown.get(container) === key && container.firstElementChild) return;
  shown.set(container, key);
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && container.contains(active) ? controlKey(active) : null;
  buildRolePicker(container, c, actions, running);
  if (focused === null) return;
  const buttons = container.querySelectorAll<HTMLButtonElement>('button');
  let again: HTMLButtonElement | null = null;
  for (const b of buttons) {
    if (controlKey(b) === focused && !b.disabled) again = b;
  }
  if (!again) {
    for (const b of buttons) {
      if (!b.disabled) { again = b; break; }
    }
  }
  again?.focus({ preventScroll: true });
}

function buildRolePicker(container: HTMLElement, c: RoleChoices, actions: RolePickerActions, running: boolean): void {
  const parts: HTMLElement[] = [], watch = (): HTMLButtonElement => choice('Spectate', c.role === 'spectator', () => actions.chooseRole('spectator'), 'role-spectate');
  if (c.canDrive) {
    const own = el('div', 'role-seats role-own'); // (what needs no friend, side by side)
    own.append(choice('Drive my own car', c.role === 'driver', () => actions.chooseRole('driver'), 'role-drive'), ...(c.canRide ? [watch()] : []));
    parts.push(own);
  } else if (c.canDriveNext) {
    if (c.drivesNext) parts.push(el('p', 'role-next', 'You drive in the next run.'));
    else {
      const b = choice('Drive next run', false, () => actions.chooseRole('driver'), 'role-drive-next');
      b.title = 'Take your own car when the next run starts';
      parts.push(b);
    }
  }
  if (c.canRide) {
    if (c.cars.length === 0) {
      parts.push(el('p', 'role-empty', running ? 'No one is driving right now.' : 'No other drivers yet. Seats appear here when a friend picks "Drive my own car".'));
    }
    for (const car of c.cars) {
      const row = el('div', 'role-car');
      const title = el('div', 'role-car-title');
      title.textContent = `Ride with ${car.nickname}`;
      const seats = el('div', 'role-seats');
      for (const s of car.seats) {
        const label = !s.mine && s.takenBy !== null ? `${s.name}: ${s.takenBy}` : s.name; // (ours is the picked one)
        const b = choice(label, s.mine, () => actions.chooseRole('passenger', { car: car.driver, seat: s.seat }), 'role-seat');
        b.dataset.car = String(car.driver);
        b.dataset.seat = String(s.seat);
        if (s.takenBy !== null && !s.mine) {
          b.disabled = true;
          b.title = `${s.takenBy} sits here`;
        }
        seats.append(b);
      }
      row.append(title, seats);
      parts.push(row);
    }
    // (During a run whoever has no seat watches anyway, and closes the menu for it.)
    if (!c.canDrive && c.role === 'passenger') parts.push(watch());
  }
  container.replaceChildren(...parts);
}
