// The lobby is a file of its own with its own styles (lobbyScreen.ts): somebody who drives alone never needs it. This stands in its
// place in the app: it fetches the file at once behind a room's link, else a moment after the menu is up, long before anybody has a
// room, and hands everything on. Only on a very slow line one sees the small panel here in between.
import { blurInside, button, el, signHead } from './dom';
import { roomCodeFromPath } from './identity';
import type { LobbyScreen } from './lobbyScreen';
import { isRunScreen } from './lobbyState';

const AFTER_MENU_MS = 1500;
/** A file that did not come is asked for again after this long, for as long as somebody waits for the lobby. */
const AGAIN_MS = 4000;
/** The panel in between shows only after this long: mostly the lobby is there before. */
const SAY_AFTER_MS = 500;

type Shown = Parameters<LobbyScreen['render']>;
type Parts = ConstructorParameters<typeof LobbyScreen>;
type Timer = ReturnType<typeof setTimeout>;

export class LobbyDoor {
  private lobby: LobbyScreen | null = null;
  private shown: Shown | null = null;
  /** The file is on its way. */
  private busy = false;
  private again: Timer | undefined;
  private say: Timer | undefined;
  private readonly between = el('div', 'panel');
  private readonly title = el('h2', 'sign-title');
  private readonly line = el('p', 'sign-line');
  private readonly reload = button('Reload', 'btn primary', () => location.reload());
  private readonly parts: Parts;

  constructor(...parts: Parts) {
    this.parts = parts;
    const [root, actions] = parts, sign = signHead(this.title, this.line), foot = el('div', 'lobby-actions');
    sign.setAttribute('role', 'status');
    foot.append(this.reload, button('Back to menu', 'btn', () => actions.leave()));
    this.between.append(sign, foot);
    this.stop();
    root.append(this.between);
    if (roomCodeFromPath(location.pathname)) this.fetch(); else setTimeout(() => this.fetch(), AFTER_MENU_MS);
  }

  /** Somebody is in a room and not in a run: they look at the place where the lobby should be. */
  private get wanted(): boolean {
    return this.shown !== null && !isRunScreen(this.shown[0].screen);
  }

  /** One request at a time, and none while the next one waits for its moment. */
  private fetch(): void {
    if (this.lobby || this.busy || this.again !== undefined) return;
    this.busy = true;
    import('./lobbyScreen').then((part) => {
      this.lobby = new part.LobbyScreen(...this.parts);
      const focused = this.between.contains(document.activeElement);
      this.stop();
      this.between.remove();
      if (!this.shown) return;
      this.lobby.render(...this.shown);
      if (focused) this.lobby.takeFocus();
    }).catch((err: unknown) => {
      console.error(err);
      this.busy = false;
      if (!this.wanted) return; // (the next room asks again)
      if (this.reload.hidden) {
        this.title.textContent = 'The lobby did not load';
        this.line.textContent = 'Check your connection, or reload this page.';
        this.reload.hidden = false;
      }
      this.again = setTimeout(() => { this.again = undefined; this.fetch(); }, AGAIN_MS);
    });
  }

  /** Nobody waits any more: the panel in between goes, and is as new for the next room. */
  private stop(): void {
    clearTimeout(this.again);
    clearTimeout(this.say);
    this.again = this.say = undefined;
    blurInside(this.between);
    this.between.hidden = this.reload.hidden = true;
    this.title.textContent = 'Joining the room…';
    this.line.textContent = '';
  }

  /** As the lobby's own (LobbyScreen.render). */
  render(...now: Shown): void {
    if (this.lobby) { this.lobby.render(...now); return; }
    this.shown = now;
    if (!this.wanted) { this.stop(); return; }
    this.fetch();
    if (this.between.hidden) this.say ??= setTimeout(() => { this.say = undefined; this.between.hidden = false; }, SAY_AFTER_MS);
  }

  hide(): void {
    this.shown = null;
    if (this.lobby) this.lobby.hide(); else this.stop();
  }

  updateLinks(): void {
    this.lobby?.updateLinks();
  }
}
