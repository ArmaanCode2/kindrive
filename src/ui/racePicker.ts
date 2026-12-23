// "Cruise or race" in the lobby: how long, and whether touching the traffic puts you out. The room's leader picks, everyone
// else sees what was picked. Built once; only values and state change.
import { RACE_LENGTHS, type RaceChoice, type RaceLength } from '../game/race';
import { el, isolateKeys } from './dom';

export interface RacePicker {
  readonly root: HTMLDivElement;
  /** Show a choice. `editable` false: somebody else's (the leader's). */
  show(race: Readonly<RaceChoice>, editable: boolean): void;
}

export function racePicker(onPick: (race: RaceChoice) => void): RacePicker {
  const root = el('div', 'race-picker');
  const label = el('label', 'field'), select = el('select', 'input');
  select.dataset.act = 'race-length';
  for (const km of RACE_LENGTHS) {
    const o = el('option', '', km === 0 ? 'Cruise (no finish line)' : `Race, ${km} km`);
    o.value = String(km);
    select.append(o);
  }
  isolateKeys(select); // arrow keys and letters pick an entry, they do not steer
  label.append(el('span', 'field-label', 'Mode'), select);
  const strictLabel = el('label', 'race-strict'), strict = el('input', 'race-box');
  strict.type = 'checkbox';
  strict.dataset.act = 'race-strict';
  strictLabel.append(strict, el('span', '', 'Strict: touch another car and you are out'));
  root.append(label, strictLabel);
  const pick = () => { const km = Number(select.value) as RaceLength; onPick({ km, strict: km !== 0 && strict.checked }); };
  select.addEventListener('change', pick);
  strict.addEventListener('change', pick);
  return {
    root,
    show(race, editable) {
      const value = String(race.km), title = editable ? '' : 'The room leader picks this';
      if (select.value !== value) select.value = value;
      if (strict.checked !== race.strict) strict.checked = race.strict;
      if (select.disabled === editable) select.disabled = strict.disabled = !editable;
      if (select.title !== title) select.title = strictLabel.title = title;
      strictLabel.hidden = race.km === 0;
    },
  };
}
