// The mode of the room in the lobby: which one, how far, its switches, and in three lines how it goes. The room's leader
// picks, everyone else sees what was picked. Built once; only values, texts and state change.
import { choiceOf, LENGTHS, type Mode, modeOf, MODES, type RaceChoice } from '../game/race';
import { el, isolateKeys } from './dom';

export const MODE_NAMES: Record<Mode, string> = { cruise: 'Cruise', race: 'Race', last: 'Last one out', chase: 'Police chase' };

/** How each mode goes, for somebody who has never played it. The first line is the goal. */
export const MODE_CARDS: Record<Mode, readonly string[]> = {
  cruise: ['Drive as far as you can.', 'Everybody shares the same road and the same traffic.', 'A crash ends your run. You can ride along with a friend then.'],
  race: ['Be the first through the finish gate.', 'You see your place and the way left all the time.', 'A crash puts you out.'],
  chase: ['Reach the gate before the police catch you.', 'Police right behind you for 8 seconds: you join them. Shake them off.', 'A crash makes you police too. All cars are equally fast, police a little faster.'],
  last: ['Be the last car still driving.', 'After a minute the car in last place goes out, then again and again.', 'Traffic and weather get worse. A crash puts you out too.'],
};

/** Drivers a mode needs before its own rules start (with fewer, everybody simply drives). */
export const MODE_NEEDS: Partial<Record<Mode, number>> = { last: 2, chase: 2 };

export interface ModePicker {
  readonly root: HTMLDivElement;
  /** Show a choice. `editable` false: somebody else's (the leader's). `drivers`: how many would drive now. */
  show(race: Readonly<RaceChoice>, editable: boolean, drivers: number): void;
}

export function modePicker(onPick: (race: RaceChoice) => void): ModePicker {
  const root = el('div', 'mode-picker');
  const modeLabel = el('label', 'field'), mode = el('select', 'input');
  mode.dataset.act = 'mode';
  for (const m of MODES) {
    const o = el('option', '', MODE_NAMES[m]);
    o.value = m;
    mode.append(o);
  }
  modeLabel.append(el('span', 'field-label', 'Mode'), mode);
  const lengthLabel = el('label', 'field'), length = el('select', 'input');
  length.dataset.act = 'race-length';
  lengthLabel.append(el('span', 'field-label', 'Finish after'), length);
  isolateKeys(mode); // arrow keys and letters pick an entry, they do not steer
  isolateKeys(length);
  const row = el('div', 'mode-row');
  row.append(modeLabel, lengthLabel);
  const strictLabel = el('label', 'race-strict'), strict = el('input', 'race-box');
  strict.type = 'checkbox';
  strict.dataset.act = 'race-strict';
  strictLabel.append(strict, el('span', '', 'Strict: touch the traffic and you are out'));
  const card = el('ul', 'mode-card'), lines = [0, 1, 2].map(() => el('li', ''));
  card.append(...lines);
  const need = el('p', 'mode-need');
  root.append(row, strictLabel, card, need);

  let filled: Mode | null = null, carded: Mode | null = null;
  const pick = () => onPick(choiceOf(mode.value as Mode, Number(length.value), strict.checked));
  mode.addEventListener('change', () => onPick(choiceOf(mode.value as Mode, 0, strict.checked))); // (each mode has its own usual gate)
  length.addEventListener('change', pick);
  strict.addEventListener('change', pick);
  return {
    root,
    show(race, editable, drivers) {
      const m = modeOf(race), lengths = LENGTHS[m], title = editable ? '' : 'The room leader picks this';
      if (filled !== m) {
        filled = m;
        length.replaceChildren(...lengths.map((km) => { const o = el('option', '', `${km} km`); o.value = String(km); return o; }));
        lengthLabel.hidden = lengths.length === 0;
        strictLabel.hidden = m !== 'race';
      }
      if (carded !== m) {
        carded = m;
        MODE_CARDS[m].forEach((text, i) => { lines[i].textContent = text; });
      }
      if (mode.value !== m) mode.value = m;
      if (length.value !== String(race.km)) length.value = String(race.km);
      if (strict.checked !== race.strict) strict.checked = race.strict;
      if (mode.disabled === editable) mode.disabled = length.disabled = strict.disabled = !editable;
      if (root.title !== title) root.title = title;
      const wants = MODE_NEEDS[m] ?? 0, text = drivers < wants ? `Needs ${wants} drivers. With fewer, everybody simply drives.` : '';
      if (need.textContent !== text) need.textContent = text;
      need.hidden = text === '';
    },
  };
}
