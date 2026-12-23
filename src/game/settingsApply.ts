// Settings -> the running game. applyGraphicsSettings keeps the quality tier and the four graphics
// options in step with the SettingsStore; applyControlSettings does the same for the input.
//
// Tier: 'auto' = the start-up benchmark's choice (setAutoTier), stepped down by the governor if frames
// run slow; low/mid/high are forced. F4 (cycleTier) writes the next choice to the store and the store
// subscription applies it, so a press is saved and applied exactly once. A tier forced in the URL
// (?tier=) applies for this visit only and is never saved; the first tier change ends it.
//
// Game.applyTier is expensive (fog, shadows, resize, sometimes a shader recompile), so it is called
// only when the resolved tier or its source changes, never for unrelated settings. Game.frame also
// calls applyTier by itself when the governor steps down; that is tracked here as the 'auto' tier.
import type { TierName } from '../render/quality';
import type { GameSettings, PictureChoices, SettingsStore, TierChoice, ViewDistance } from './settings';

export type TierSource = 'auto' | 'manual';

/** What applyGraphicsSettings needs from Game (game.ts implements it; the four setters keep their value across applyTier). */
export interface GraphicsGame {
  readonly tier: { readonly name: TierName };
  readonly tierSource: TierSource;
  applyTier(name: TierName, source: TierSource): void;
  setShadows(on: boolean): void;
  setViewDistance(v: ViewDistance): void;
  setPictureOptions(o: Readonly<PictureChoices>): void;
  setRenderScaleCap(cap: number): void;
  setFpsCap(fps: GameSettings['graphics']['fpsCap']): void;
}

export interface GraphicsSettingsOptions {
  /** What 'auto' means until setAutoTier is called. Default: the game's tier at the time of the call. */
  autoTier?: TierName;
  /** A tier forced for this visit only (?tier= in the URL). Never saved; the first tier change ends it. */
  sessionTier?: TierName | null;
}

export interface GraphicsSettingsLink {
  /** The benchmark has picked: 'auto' now means this tier (applied at once if the choice is 'auto'). */
  setAutoTier(name: TierName): void;
  /** F4: save the next tier choice (Auto -> Low -> Mid -> High -> Auto); the store change applies it. */
  cycleTier(): void;
  dispose(): void;
}

const TIER_ORDER: readonly TierChoice[] = ['auto', 'low', 'mid', 'high'];

export function nextTierChoice(choice: TierChoice): TierChoice {
  return TIER_ORDER[(TIER_ORDER.indexOf(choice) + 1) % TIER_ORDER.length];
}

type Graphics = GameSettings['graphics'];

export function applyGraphicsSettings(
  game: GraphicsGame,
  store: SettingsStore,
  options: GraphicsSettingsOptions = {},
): GraphicsSettingsLink {
  let autoTier: TierName = options.autoTier ?? game.tier.name;
  let sessionTier: TierName | null = options.sessionTier ?? null;
  let applied: { name: TierName; source: TierSource } | null = null;
  let last: Readonly<Graphics> | null = null;

  const sync = (g: Readonly<Graphics>): void => {
    if (last && g.tier !== last.tier) sessionTier = null; // the player picked a tier
    const want: { name: TierName; source: TierSource } = sessionTier
      ? { name: sessionTier, source: 'manual' }
      : g.tier === 'auto' ? { name: autoTier, source: 'auto' } : { name: g.tier, source: 'manual' };

    let tierApplied = false;
    if (!applied) {
      // First run: the game was built on some tier already; skip a redundant (costly) re-apply.
      if (game.tier.name !== want.name || game.tierSource !== want.source) {
        game.applyTier(want.name, want.source);
        tierApplied = true;
      }
      applied = want;
    } else if (applied.name !== want.name || applied.source !== want.source) {
      // Leaving 'auto': remember where auto settled (the benchmark's pick, or the governor's step down).
      if (applied.source === 'auto' && want.source === 'manual' && game.tierSource === 'auto') autoTier = game.tier.name;
      game.applyTier(want.name, want.source);
      applied = want;
      tierApplied = true;
    }

    const all = tierApplied || !last;
    if (all || g.shadows !== last!.shadows) game.setShadows(g.shadows);
    if (all || g.viewDistance !== last!.viewDistance) game.setViewDistance(g.viewDistance);
    if (all || g.reflections !== last!.reflections || g.glow !== last!.glow || g.smoothEdges !== last!.smoothEdges || g.weather !== last!.weather) game.setPictureOptions(g);
    if (all || g.renderScaleCap !== last!.renderScaleCap) game.setRenderScaleCap(g.renderScaleCap);
    if (all || g.fpsCap !== last!.fpsCap) game.setFpsCap(g.fpsCap);
    last = g; // the store replaces its settings object on every change, so keeping it is safe
  };

  sync(store.get().graphics);
  const unsubscribe = store.subscribe((s) => sync(s.graphics));

  return {
    setAutoTier(name) {
      autoTier = name;
      if (applied?.source === 'auto') sync(store.get().graphics);
    },
    cycleTier() {
      const current: TierChoice = sessionTier ?? store.get().graphics.tier;
      sessionTier = null;
      store.update({ graphics: { tier: nextTierChoice(current) } });
    },
    dispose() {
      unsubscribe();
    },
  };
}

/** What applyControlSettings needs from InputManager. */
export interface ControlsTarget {
  setControls(c: { steeringSensitivity: number; gamepadDeadzone: number; gamepadRumble: boolean }): void;
}

/** Keep the input's steering sensitivity and stick dead zone in step with the store. Returns unsubscribe. */
export function applyControlSettings(input: ControlsTarget, store: SettingsStore): () => void {
  let sensitivity = NaN;
  let deadzone = NaN;
  let rumble: boolean | null = null;
  const sync = (s: Readonly<GameSettings>): void => {
    const c = s.controls;
    if (c.steeringSensitivity === sensitivity && c.gamepadDeadzone === deadzone && c.gamepadRumble === rumble) return;
    sensitivity = c.steeringSensitivity;
    deadzone = c.gamepadDeadzone;
    rumble = c.gamepadRumble;
    input.setControls({ steeringSensitivity: sensitivity, gamepadDeadzone: deadzone, gamepadRumble: rumble });
  };
  sync(store.get());
  return store.subscribe(sync);
}
