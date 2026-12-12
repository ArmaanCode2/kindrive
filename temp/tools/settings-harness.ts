// Dev-only harness for the settings dialog (see settings-harness.html): the real dialog, store,
// InputManager and applyGraphicsSettings, with a fake game that records the calls it receives.
// Wired the way main.ts should wire them (see the Phase 3 workstream E report).
import { SettingsStore } from '../../src/game/settings';
import { applyControlSettings, applyGraphicsSettings, type GraphicsGame, type TierSource } from '../../src/game/settingsApply';
import { InputManager } from '../../src/input/input';
import type { TierName } from '../../src/render/quality';
import { mountSettings } from '../../src/ui/settings/index';

const calls: string[] = [];
const logEl = document.getElementById('log')!;
const log = (line: string) => {
  calls.push(line);
  logEl.textContent = calls.slice(-8).join('\n');
};

const game: GraphicsGame & { tier: { name: TierName }; tierSource: TierSource } = {
  tier: { name: 'mid' },
  tierSource: 'auto',
  applyTier(name, source) { this.tier = { name }; this.tierSource = source; log(`applyTier ${name} ${source}`); },
  setShadows(on) { log(`setShadows ${on}`); },
  setViewDistance(v) { log(`setViewDistance ${v}`); },
  setRenderScaleCap(cap) { log(`setRenderScaleCap ${cap}`); },
  setFpsCap(fps) { log(`setFpsCap ${fps}`); },
};

// Fake start menu and (with ?run) a visible run roster, to see the gear next to them.
const menu = document.createElement('div');
menu.className = 'panel menu';
const h1 = document.createElement('h1');
h1.className = 'menu-title';
h1.textContent = 'KinDrive';
const p = document.createElement('p');
p.className = 'menu-tagline';
p.textContent = 'Settings harness: the real dialog, a fake game.';
menu.append(h1, p);
document.getElementById('ui')!.append(menu);
if (new URLSearchParams(location.search).has('run')) {
  const run = document.createElement('div');
  run.className = 'run-panel';
  for (const name of ['Ann (you)', 'Ben', 'Cal']) {
    const row = document.createElement('div');
    row.className = 'run-player';
    row.textContent = name;
    run.append(row);
  }
  document.getElementById('run')!.append(run);
}

const store = new SettingsStore(localStorage);
const input = new InputManager(document.getElementById('app')!);
const graphics = applyGraphicsSettings(game, store, { autoTier: 'mid' });
applyControlSettings(input, store);
const opens: boolean[] = [];
const inRun = new URLSearchParams(location.search).has('run');
const ui = mountSettings(document.body, store, {
  onOpenChange(open) {
    opens.push(open);
    input.setBlocked(open);
    log(`onOpenChange ${open}`);
  },
  inRun: () => inRun, // main.ts: () => game.mode === 'solo' || (in a room run, driving)
});

// What reaches the game's window listeners (bubble phase), to check the dialog keeps keys away.
const windowKeys: string[] = [];
window.addEventListener('keydown', (e) => windowKeys.push(e.code));

// The game loop's part: F4 -> cycleTier (main.ts: game.onTierOverride = () => graphics.cycleTier()).
const frame = () => {
  const inp = input.poll();
  if (inp.cycleTier) graphics.cycleTier();
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

(window as unknown as Record<string, unknown>).__harness = { store, ui, calls, opens, windowKeys, input, game };
