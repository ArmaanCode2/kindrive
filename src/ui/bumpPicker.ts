// "Bumping" in the lobby: whether the players' cars can touch each other. The room's leader picks, everyone else sees
// what was picked. Built once; only values and state change.
import { el } from './dom';

export interface BumpPicker {
  readonly root: HTMLDivElement;
  /** Show a choice. `editable` false: somebody else's (the leader's). `always`: the mode has it on anyway. */
  show(on: boolean, editable: boolean, always?: boolean): void;
}

export function bumpPicker(onPick: (on: boolean) => void): BumpPicker {
  const root = el('div', 'bump-picker'), label = el('label', 'race-strict'), box = el('input', 'race-box');
  box.type = 'checkbox';
  box.dataset.act = 'bumping';
  label.append(box, el('span', '', 'Bumping: your cars can touch'));
  const help = el('p', 'bump-help', 'A hard hit can end your run. You still drive through friends without a direct link.');
  help.id = 'bump-help';
  box.setAttribute('aria-describedby', help.id);
  root.append(label, help);
  box.addEventListener('change', () => onPick(box.checked));
  return {
    root,
    show(chosen, leads, always = false) {
      const on = chosen || always, editable = leads && !always, title = always ? 'Always on in this mode' : leads ? '' : 'The room leader picks this';
      if (box.checked !== on) box.checked = on;
      if (box.disabled === editable) box.disabled = !editable;
      if (label.title !== title) label.title = title;
    },
  };
}
