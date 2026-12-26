// The settings dialog: a gear button in the top-right corner (menu and runs) opens an opaque panel with
// Graphics, Controls, Camera, Display and Audio sections (model.ts). Every control applies at once
// through SettingsStore.update; the dialog follows the store, so F4 and "Reset to defaults" show up
// while it is open.
//
// A native <dialog> opened with showModal(): the page behind is inert, Esc closes, focus is trapped
// (Tab wraps from Done to the close button and back) and returns to the gear on close. The backdrop is
// not drawn (no full-screen translucent layer). Key presses inside the dialog do not reach the game's
// window listeners (keyup does, so a key held when the dialog opened is released); the caller also
// stops game input through hooks.onOpenChange. All text goes in through textContent.
//
// Sliders show their value while dragged and apply it on release (one change, not one per step: a
// render-scale change resizes the canvas). Settings saved in another tab are followed (sync.ts).
import './settings.css';
import type { GameSettings, SettingsStore } from '../../game/settings';
import { carButtons, closeLists } from '../carPicker';
import { lookButtons } from '../lookPicker';
import {
  CREDITS,
  formatSlider, gearPath, SECTIONS, sliderToValue, sliderValueText, valueToSlider,
  type ChoiceSpec, type KeyListSpec, type SectionSpec, type SliderSpec, type ToggleSpec,
} from './model';
import { DEFAULT_KEEP, type Keeper } from '../../game/keep';
import { askKeep, keepSelect } from './keepDialog';
import { followOtherTabs } from './sync';

export { askKeep };

export interface SettingsHooks {
  /** Called with true when the dialog opens and false when it closes. */
  onOpenChange?(open: boolean): void;
  /**
   * True while the player's car is in a run (solo, or driving in a room): the dialog then says the car
   * keeps going while it is open (game input is blocked meanwhile). Asked each time the dialog opens.
   */
  inRun?(): boolean;
  /** How long this browser keeps what is saved; left out, the settings do not speak of it. */
  keeper?: Keeper;
}

const RUN_NOTE = 'Your car keeps going while settings are open.';

export interface SettingsUi {
  open(): void;
  close(): void;
  isOpen(): boolean;
}

type Refresh = (s: Readonly<GameSettings>) => void;

const SVG_NS = 'http://www.w3.org/2000/svg';
let mounted = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function gearIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const outline = document.createElementNS(SVG_NS, 'path');
  outline.setAttribute('d', gearPath());
  const hole = document.createElementNS(SVG_NS, 'circle');
  hole.setAttribute('cx', '12');
  hole.setAttribute('cy', '12');
  hole.setAttribute('r', '3.2');
  for (const shape of [outline, hole]) {
    shape.setAttribute('fill', 'none');
    shape.setAttribute('stroke', 'currentColor');
    shape.setAttribute('stroke-width', '1.8');
    shape.setAttribute('stroke-linejoin', 'round');
  }
  svg.append(outline, hole);
  return svg;
}

export function mountSettings(root: HTMLElement, store: SettingsStore, hooks: SettingsHooks = {}): SettingsUi {
  const uid = `kd-settings-${++mounted}`;
  const refreshers: Refresh[] = [];
  let openNow = false;
  let selected = 0;

  // ---------------------------------------------------------------- gear
  const gear = el('button', 'settings-gear');
  gear.type = 'button';
  gear.title = 'Settings';
  gear.setAttribute('aria-label', 'Settings');
  gear.setAttribute('aria-haspopup', 'dialog');
  gear.setAttribute('aria-expanded', 'false');
  gear.setAttribute('aria-controls', uid);
  gear.append(gearIcon());
  gear.addEventListener('click', () => open());
  // Focus comes back to the gear on close. The first driving key takes it away again, so the focus
  // ring does not sit there mid-drive and a later Enter cannot reopen the dialog by accident.
  gear.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Tab' && e.key !== 'Shift') gear.blur();
  });

  // ---------------------------------------------------------------- dialog frame
  const dialog = el('dialog', 'settings');
  dialog.id = uid;
  dialog.tabIndex = -1; // clicks on plain text keep focus (and key handling) inside the dialog
  const titleId = `${uid}-title`;
  dialog.setAttribute('aria-labelledby', titleId);

  const head = el('div', 'settings-head');
  const title = el('h2', 'settings-title', 'Settings');
  title.id = titleId;
  const closeBtn = el('button', 'settings-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close settings');
  closeBtn.addEventListener('click', () => close());
  head.append(title, closeBtn);
  const runNote = el('p', 'settings-run-note', RUN_NOTE);
  runNote.id = `${uid}-run-note`;
  runNote.hidden = true;

  const tabList = el('div', 'settings-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Settings sections');
  const body = el('div', 'settings-body');
  const tabs: HTMLButtonElement[] = [];
  const panels: HTMLElement[] = [];

  SECTIONS.forEach((section, i) => {
    const tab = el('button', 'settings-tab', section.title);
    tab.type = 'button';
    tab.id = `${uid}-tab-${section.id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `${uid}-panel-${section.id}`);
    tab.addEventListener('click', () => select(i, false));
    tabs.push(tab);
    tabList.append(tab);
    const panel = buildPanel(section);
    panels.push(panel);
    body.append(panel);
  });

  const credits = el('p', 'settings-credits');
  for (const c of CREDITS) {
    if (typeof c === 'string') { credits.append(c); continue; }
    const link = el('a', '', c.text);
    link.href = c.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    credits.append(link);
  }
  body.append(credits);

  tabList.addEventListener('keydown', (e) => {
    const n = tabs.length;
    let next = -1;
    if (e.key === 'ArrowRight') next = (selected + 1) % n;
    else if (e.key === 'ArrowLeft') next = (selected + n - 1) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    select(next, true);
  });

  const foot = el('div', 'settings-foot');
  const status = el('p', 'settings-status');
  status.setAttribute('role', 'status');
  const resetBtn = el('button', 'btn', 'Reset to defaults');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    store.reset();
    status.textContent = 'Settings reset to defaults.';
  });
  const doneBtn = el('button', 'btn primary', 'Done');
  doneBtn.type = 'button';
  doneBtn.addEventListener('click', () => close());
  foot.append(status, resetBtn, doneBtn);

  dialog.append(head, runNote, tabList, body, foot);
  root.append(gear, dialog);
  select(0, false);
  followOtherTabs(store);

  // ---------------------------------------------------------------- keys
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      // Focus trap: the close button is the first stop, Done the last.
      const active = document.activeElement;
      if (e.shiftKey && (active === closeBtn || active === dialog)) {
        e.preventDefault();
        doneBtn.focus();
      } else if (!e.shiftKey && active === doneBtn) {
        e.preventDefault();
        closeBtn.focus();
      }
    }
    // Arrow keys on a slider, Space on a switch, R, C, F4... must not reach the game.
    e.stopPropagation();
  });
  // Esc, caught before anything else sees it (e.g. a run panel that also opens on Esc).
  window.addEventListener('keydown', (e) => {
    if (!openNow || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }, true);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => {
    if (openNow) close(); // closed some other way: keep the state and the hooks in step
  });

  // ---------------------------------------------------------------- store
  const refreshAll = (s: Readonly<GameSettings>) => {
    for (const r of refreshers) r(s);
  };
  refreshAll(store.get());
  store.subscribe(refreshAll);

  function select(i: number, focus: boolean): void {
    selected = i;
    tabs.forEach((t, j) => {
      const on = j === i;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      panels[j].hidden = !on;
    });
    body.scrollTop = 0;
    if (focus) tabs[i].focus();
  }

  function open(): void {
    if (openNow) return;
    openNow = true;
    refreshAll(store.get());
    status.textContent = '';
    runNote.hidden = !hooks.inRun?.();
    // Said by screen readers on opening, with the title.
    if (runNote.hidden) dialog.removeAttribute('aria-describedby');
    else dialog.setAttribute('aria-describedby', runNote.id);
    dialog.showModal();
    gear.setAttribute('aria-expanded', 'true');
    tabs[selected].focus();
    hooks.onOpenChange?.(true);
  }

  function close(): void {
    if (!openNow) return;
    openNow = false;
    closeLists(dialog);
    if (dialog.open) dialog.close();
    gear.setAttribute('aria-expanded', 'false');
    gear.focus({ preventScroll: true });
    hooks.onOpenChange?.(false);
  }

  // ---------------------------------------------------------------- builders
  function buildPanel(section: SectionSpec): HTMLElement {
    const panel = el('section', 'settings-panel');
    panel.id = `${uid}-panel-${section.id}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `${uid}-tab-${section.id}`);
    let noteId: string | undefined;
    if (section.note) {
      const note = el('p', 'set-note', section.note);
      noteId = `${uid}-note-${section.id}`;
      note.id = noteId;
      panel.append(note);
    }
    for (const c of section.controls) {
      if (c.kind === 'slider') panel.append(slider(c, noteId));
      else if (c.kind === 'choice') panel.append(choice(c));
      else if (c.kind === 'toggle') panel.append(toggle(c));
      else if (c.kind === 'car' || c.kind === 'look') { const { row: r } = row(c.id, c.label, c.hint, null); r.classList.add('set-wide'); r.append((c.kind === 'car' ? carButtons : lookButtons)(store)); panel.append(r); }
      else if (c.kind === 'keep') { if (hooks.keeper) panel.append(keep(c.id, c.label, c.hint, hooks.keeper)); }
      else panel.append(keyList(c));
    }
    return panel;
  }

  /** Label and hint column of a row; returns the row and the hint's id. */
  function row(id: string, label: string, hint: string, labelFor: string | null): { row: HTMLDivElement; hintId: string | null; labelId: string } {
    const r = el('div', 'set-row');
    const text = el('div', 'set-text');
    const labelEl = labelFor ? el('label', 'set-label', label) : el('span', 'set-label', label);
    if (labelEl instanceof HTMLLabelElement && labelFor) labelEl.htmlFor = labelFor;
    const labelId = `${uid}-${id}-label`;
    labelEl.id = labelId;
    text.append(labelEl);
    let hintId: string | null = null;
    if (hint) {
      const h = el('p', 'set-hint', hint);
      hintId = `${uid}-${id}-hint`;
      h.id = hintId;
      text.append(h);
    }
    r.append(text);
    return { row: r, hintId, labelId };
  }

  function slider(spec: SliderSpec, noteId?: string): HTMLDivElement {
    const inputId = `${uid}-${spec.id}`;
    const { row: r, hintId } = row(spec.id, spec.label, spec.hint, inputId);
    const disabled = !!spec.disabled;
    if (disabled) r.classList.add('is-disabled');
    const wrap = el('div', 'set-control set-slider');
    const input = el('input');
    input.type = 'range';
    input.id = inputId;
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.disabled = disabled;
    // A disabled slider is explained by the section note.
    const describedBy = [hintId, disabled ? noteId : null].filter(Boolean).join(' ');
    if (describedBy) input.setAttribute('aria-describedby', describedBy);
    const out = el('output', 'set-value');
    out.htmlFor.add(inputId);
    out.setAttribute('aria-hidden', 'true'); // the slider's aria-valuetext says the same
    const show = () => {
      const units = Number(input.value);
      out.textContent = formatSlider(spec, units);
      input.setAttribute('aria-valuetext', sliderValueText(spec, units));
    };
    input.addEventListener('input', show); // while dragging: the number only
    input.addEventListener('change', () => {
      // On release (or each arrow-key step): apply once.
      show();
      store.update(spec.patch(sliderToValue(spec, Number(input.value))));
    });
    refreshers.push((s) => {
      const units = String(valueToSlider(spec, spec.get(s)));
      if (input.value !== units) input.value = units;
      show();
    });
    wrap.append(input, out);
    r.append(wrap);
    return r;
  }

  function choice(spec: ChoiceSpec): HTMLDivElement {
    const { row: r, hintId, labelId } = row(spec.id, spec.label, spec.hint, null);
    const group = el('div', 'set-control seg');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-labelledby', labelId);
    if (hintId) group.setAttribute('aria-describedby', hintId);
    const inputs: HTMLInputElement[] = [];
    for (const o of spec.options) {
      const opt = el('label', 'seg-opt');
      const input = el('input');
      input.type = 'radio';
      input.name = `${uid}-${spec.id}`;
      input.value = o.value;
      input.addEventListener('change', () => {
        if (input.checked) store.update(spec.patch(input.value));
      });
      inputs.push(input);
      opt.append(input, el('span', '', o.label));
      group.append(opt);
    }
    refreshers.push((s) => {
      const v = spec.get(s);
      for (const input of inputs) input.checked = input.value === v;
    });
    r.append(group);
    return r;
  }

  function toggle(spec: ToggleSpec): HTMLDivElement {
    const inputId = `${uid}-${spec.id}`;
    const { row: r, hintId } = row(spec.id, spec.label, spec.hint, inputId);
    const wrap = el('div', 'set-control');
    const input = el('input', 'switch');
    input.type = 'checkbox';
    input.id = inputId;
    input.setAttribute('role', 'switch');
    if (hintId) input.setAttribute('aria-describedby', hintId);
    input.addEventListener('change', () => store.update(spec.patch(input.checked)));
    refreshers.push((s) => {
      input.checked = spec.get(s);
    });
    wrap.append(input);
    r.append(wrap);
    return r;
  }

  function keep(id: string, label: string, hint: string, keeper: Keeper): HTMLDivElement {
    const inputId = `${uid}-${id}`, { row: r, hintId } = row(id, label, hint, inputId), wrap = el('div', 'set-control');
    const select = keepSelect(keeper.choice ?? DEFAULT_KEEP, (k) => keeper.choose(k));
    select.id = inputId;
    if (hintId) select.setAttribute('aria-describedby', hintId);
    refreshers.push(() => { select.value = keeper.choice ?? DEFAULT_KEEP; });
    wrap.append(select);
    r.append(wrap);
    return r;
  }

  function keyList(spec: KeyListSpec): HTMLDivElement {
    const box = el('div', 'set-keys');
    for (const g of spec.groups) {
      box.append(el('h3', 'set-subhead', g.title));
      const dl = el('dl', 'keys');
      for (const rowSpec of g.rows) {
        const dt = el('dt');
        rowSpec.keys.forEach((k, i) => {
          if (i > 0) dt.append(document.createTextNode(' '));
          dt.append(el('kbd', '', k));
        });
        dl.append(dt, el('dd', '', rowSpec.action));
      }
      box.append(dl);
    }
    return box;
  }

  return { open, close, isOpen: () => openNow };
}
