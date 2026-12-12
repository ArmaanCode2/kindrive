// Settings across tabs. Each tab holds its own copy of the settings and saves the whole object on every
// change, so without this a second tab would write its stale copy over a change made in the first.
// The browser fires 'storage' in the other tabs when one saves: take the saved value (validated like a
// load) through the store, which tells subscribers (game, dialog). Saving it back writes identical text,
// which fires no further event, so two tabs never ping-pong.
import { sanitizeSettings, SETTINGS_KEY, type SettingsStore } from '../../game/settings';

/** Follow settings saved by other tabs. Returns a function that stops following. */
export function followOtherTabs(store: SettingsStore, target: EventTarget = window): () => void {
  const onStorage = (e: Event) => {
    const { key, newValue } = e as StorageEvent;
    if (key !== SETTINGS_KEY || newValue === null) return; // other keys; removed or cleared storage
    let parsed: unknown;
    try {
      parsed = JSON.parse(newValue);
    } catch {
      return;
    }
    const next = sanitizeSettings(parsed);
    if (JSON.stringify(next) === JSON.stringify(store.get())) return; // nothing new (e.g. our own text)
    store.update(next);
  };
  target.addEventListener('storage', onStorage);
  return () => target.removeEventListener('storage', onStorage);
}
