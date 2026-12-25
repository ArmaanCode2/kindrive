// A choice of yes or no with a line that says what it means: "Bumping" in the lobby. In a room the leader picks, everyone else sees what
// was picked. Built once; only values and state change.
import { el } from './dom';

export interface SwitchPicker {
  readonly root: HTMLDivElement;
  /** Show a choice. `editable` false: somebody else's (the leader's). */
  show(on: boolean, editable: boolean): void;
}

/** (Each has a line of its own for the screen readers to find.) */
let made = 0;

/** `act`: its name for scripts and tests. */
export function switchPicker(act: string, name: string, meaning: string, onPick: (on: boolean) => void): SwitchPicker {
  const root = el('div', 'switch-picker'), label = el('label', 'race-strict'), box = el('input', 'race-box');
  box.type = 'checkbox';
  box.dataset.act = act;
  label.append(box, el('span', '', name));
  const help = el('p', 'switch-help', meaning);
  help.id = `switch-help-${++made}`;
  box.setAttribute('aria-describedby', help.id);
  root.append(label, help);
  box.addEventListener('change', () => onPick(box.checked));
  return {
    root,
    show(on, editable) {
      const title = editable ? '' : 'The room leader picks this';
      if (box.checked !== on) box.checked = on;
      if (box.disabled === editable) box.disabled = !editable;
      if (label.title !== title) label.title = title;
    },
  };
}
