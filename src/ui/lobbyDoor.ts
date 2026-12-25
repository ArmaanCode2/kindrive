// The lobby is a file of its own with its own styles (lobbyScreen.ts): somebody who drives alone never needs it. This stands in its
// place in the app: it fetches the file at once behind a room's link, else a moment after the menu is up, long before anybody has a
// room, and hands everything on. Only on a very slow line one sees the small panel here in between.
import { button, el, signHead } from './dom';
import { roomCodeFromPath } from './identity';
import type { LobbyScreen } from './lobbyScreen';
import { isRunScreen } from './lobbyState';

const AFTER_MENU_MS = 1500;
/** A file that did not come is asked for again after this long. */
const AGAIN_MS = 4000;
/** The panel in between shows only after this long: mostly the lobby is there before. */
const SAY_AFTER_MS = 500;

type Shown = Parameters<LobbyScreen['render']>;
type Parts = ConstructorParameters<typeof LobbyScreen>;

export class LobbyDoor {
  private lobby: LobbyScreen | null = null;
  private shown: Shown | null = null;
  private asked = false;
  private readonly between = el('div', 'panel');
  private readonly line = el('p', 'sign-line');
  private readonly parts: Parts;

  constructor(...parts: Parts) {
    this.parts = parts;
    const [root, actions] = parts, leave = button('Back to menu', 'btn', () => actions.leave());
    this.between.hidden = true;
    this.between.append(signHead(el('h2', 'sign-title', 'Joining the room…'), this.line), leave);
    root.append(this.between);
    if (roomCodeFromPath(location.pathname)) this.fetch(); else setTimeout(() => this.fetch(), AFTER_MENU_MS);
  }

  private fetch(): void {
    if (this.asked) return;
    this.asked = true;
    import('./lobbyScreen').then((part) => {
      this.lobby = new part.LobbyScreen(...this.parts);
      this.between.remove();
      if (this.shown) this.lobby.render(...this.shown);
    }).catch((err: unknown) => {
      console.error(err);
      this.asked = false;
      this.line.textContent = 'A part of the game did not load. Check your connection, or reload this page.';
      setTimeout(() => this.fetch(), AGAIN_MS);
    });
  }

  /** As the lobby's own (LobbyScreen.render). */
  render(...now: Shown): void {
    if (this.lobby) { this.lobby.render(...now); return; }
    this.shown = now;
    this.fetch();
    setTimeout(() => { this.between.hidden = !this.shown || isRunScreen(this.shown[0].screen); }, SAY_AFTER_MS);
  }

  hide(): void {
    this.shown = null;
    this.between.hidden = true;
    this.lobby?.hide();
  }

  updateLinks(): void {
    this.lobby?.updateLinks();
  }
}
