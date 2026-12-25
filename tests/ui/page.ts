// A page small enough for a test: elements with children, text, attributes, clicks and one focus, as far as the panels in src/ui use
// them. There is no innerHTML on purpose: a panel that wrote one would show nothing here.
import { vi } from 'vitest';

type Listener = (e: { type: string; target: Tag; repeat?: boolean; preventDefault(): void; stopPropagation(): void }) => void;

export class Tag {
  static focused: Tag | null = null;
  /** Focus calls that let the page scroll to the element: a redraw must not make any. */
  static jumps = 0;
  parent: Tag | null = null;
  nodes: (Tag | string)[] = [];
  id = ''; title = ''; value = ''; type = ''; src = ''; alt = '';
  hidden = false; disabled = false; checked = false; readOnly = false; draggable = true;
  className = '';
  scrollTop = 0;
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly style = { setProperty: (): void => {} };
  private readonly listeners = new Map<string, Listener[]>();
  readonly classList = {
    contains: (c: string): boolean => this.className.split(' ').includes(c),
    add: (c: string): void => { this.classList.toggle(c, true); },
    remove: (c: string): void => { this.classList.toggle(c, false); },
    toggle: (c: string, on = !this.classList.contains(c)): void => { this.className = [...this.className.split(' ').filter((x) => x && x !== c), ...(on ? [c] : [])].join(' '); },
  };

  constructor(readonly tagName: string) {}

  get children(): Tag[] { return this.nodes.filter((n): n is Tag => typeof n !== 'string'); }
  get parentElement(): Tag | null { return this.parent; }
  /** Where its upper edge is: a test that needs a layout says so. */
  place = (): number => 0;
  getBoundingClientRect(): { top: number } { return { top: this.place() }; }
  get firstElementChild(): Tag | null { return this.children[0] ?? null; }
  get textContent(): string { return this.nodes.map((n) => (typeof n === 'string' ? n : n.textContent)).join(''); }
  set textContent(text: string) { this.replaceChildren(...(text === '' ? [] : [text])); }
  append(...nodes: (Tag | string)[]): void {
    for (const n of nodes) {
      if (typeof n !== 'string') { n.leave(); n.parent = this; }
      this.nodes.push(n);
    }
  }
  replaceChildren(...nodes: (Tag | string)[]): void {
    for (const c of this.children) c.leave();
    this.nodes = [];
    this.append(...nodes);
  }
  /** (An element that is taken out of the page loses the focus, as in a browser.) */
  private leave(): void {
    if (!this.parent) return;
    if (Tag.focused && this.contains(Tag.focused)) Tag.focused = null;
    this.parent.nodes = this.parent.nodes.filter((n) => n !== this);
    this.parent = null;
  }
  remove(): void { this.leave(); }
  contains(other: Tag | null): boolean { for (let n = other; n; n = n.parent) if (n === this) return true; return false; }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
  addEventListener(type: string, fn: Listener): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  dispatch(type: string): void { for (let n: Tag | null = this; n; n = n.parent) for (const fn of n.listeners.get(type) ?? []) fn({ type, target: this, preventDefault: () => {}, stopPropagation: () => {} }); }
  click(): void { if (!this.disabled) this.dispatch('click'); }
  /** On the page and not in anything hidden. */
  get shown(): boolean { for (let n: Tag | null = this; n; n = n.parent) if (n.hidden) return false; return true; }
  focus(o?: { preventScroll?: boolean }): void { if (!this.shown || this.disabled) return; const had = Tag.focused; Tag.focused = this; if (!o?.preventScroll) Tag.jumps++; if (had !== this) this.dispatch('focusin'); }
  blur(): void { if (Tag.focused === this) Tag.focused = null; }
  /** `tag`, `.class` and `[data-name="value"]`, one of them; a state such as :popover-open is never there. */
  querySelectorAll(selector: string): Tag[] {
    const data = /^\[data-([\w-]+)="?([\w-]+)"?\]$/.exec(selector), fits = (t: Tag): boolean => (selector.includes(':') ? false : data ? t.dataset[data[1]] === data[2] : selector.startsWith('.') ? t.classList.contains(selector.slice(1)) : t.tagName === selector);
    return this.children.flatMap((c) => [...(fits(c) ? [c] : []), ...c.querySelectorAll(selector)]);
  }
  querySelector(selector: string): Tag | null { return this.querySelectorAll(selector)[0] ?? null; }
}

/** Puts it in place of the browser's; the root for the panels. */
export function openPage(): Tag {
  Tag.focused = null;
  Tag.jumps = 0;
  vi.stubGlobal('HTMLElement', Tag);
  vi.stubGlobal('document', { createElement: (tag: string) => new Tag(tag), get activeElement() { return Tag.focused; } });
  return new Tag('body');
}
