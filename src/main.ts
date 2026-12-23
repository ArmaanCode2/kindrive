import { App } from './game/app';
import { BestDrive } from './game/best';
import { Game } from './game/game';
import { SettingsStore, type SettingsStorage } from './game/settings';
import { applyControlSettings, applyGraphicsSettings } from './game/settingsApply';
import { initPhysics } from './physics/physics';
import { ROAD_SEED } from './net/protocol';
import { pickSky } from './world/conditions';
import type { TierName } from './render/quality';
import { createRenderer } from './render/scene';
import { chooseTierFromBenchmark, gpuTierHint, readGpuName } from './render/tierDetect';
import { DENSEST_SKIP, setTrafficDensityOverride } from './traffic/conveyor';
import { mountSettings } from './ui/settings/index';

const TIER_NAMES: TierName[] = ['low', 'mid', 'high'];
const params = new URLSearchParams(location.search);

/** ?tier=low|mid|high forces a tier for this visit (never saved); null otherwise. */
function urlTier(): TierName | null {
  const fromUrl = params.get('tier');
  return fromUrl && (TIER_NAMES as string[]).includes(fromUrl) ? (fromUrl as TierName) : null;
}

/** localStorage, or null where storage is blocked (private mode, sandboxed iframes). */
function settingsStorage(): SettingsStorage | null {
  try {
    const s = window.localStorage;
    s.getItem('kindrive.settings'); // throws when blocked
    return s;
  } catch {
    return null;
  }
}

/** Show a message over the game; also takes down the loading screen so the message is visible. */
function notice(html: string): HTMLDivElement {
  document.getElementById('boot')?.remove();
  const el = document.createElement('div');
  el.className = 'notice';
  el.innerHTML = html;
  document.getElementById('overlay')!.appendChild(el);
  return el;
}

async function boot(): Promise<void> {
  const container = document.getElementById('app')!;
  const renderer = createRenderer(container);
  if (!renderer) {
    notice('Your browser is drawing 3D graphics without the graphics hardware, so the game would be a slideshow. ' +
      'Turn on hardware acceleration in your browser settings (Chrome: Settings → System), then reload.');
    return;
  }
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    renderer.setAnimationLoop(null);
    notice('The graphics driver reset. Reload the page to keep driving.');
  });
  try {
    await initPhysics();
  } catch (err) {
    notice('The physics engine could not start in this browser. Try an up-to-date Chrome, Edge or Firefox.');
    console.error(err);
    return;
  }

  // Debug switches for the P1 exit check: ?traffic=dense and ?internal=720.
  const dense = params.get('traffic') === 'dense';
  if (dense) setTrafficDensityOverride(DENSEST_SKIP);
  const internal = Number(params.get('internal'));

  // Player settings (P3): one store, saved in localStorage; it migrates the old F4 tier key.
  const store = new SettingsStore(settingsStorage());
  const gpuName = readGpuName(renderer.getContext() as WebGL2RenderingContext);
  const hintTier = gpuTierHint(gpuName);
  const forced = urlTier();
  const choice = store.get().graphics.tier;
  const game = new Game(renderer, ROAD_SEED, forced ?? (choice === 'auto' ? hintTier : choice), gpuName);
  game.tierSource = forced || choice !== 'auto' ? 'manual' : 'auto';
  game.denseTraffic = dense;
  game.best = new BestDrive(settingsStorage());
  const [weather, time] = (params.get('sky') ?? '').split('-');
  game.debugSky = pickSky({ weather, time });
  // Every visit drives through its own weather and traffic; ?seed=7 repeats one.
  game.sim.soloSeed = params.has('seed') ? Number(params.get('seed')) | 0 : crypto.getRandomValues(new Int32Array(1))[0];
  if (internal > 0) game.fixedInternalHeight = internal;
  game.applySettings(store.get());
  store.subscribe((s) => game.applySettings(s));
  const graphics = applyGraphicsSettings(game, store, { autoTier: hintTier, sessionTier: forced });
  applyControlSettings(game.input, store);
  game.onTierOverride = () => graphics.cycleTier();
  const resize = () => game.resize(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);
  renderer.setAnimationLoop((now) => game.frame(now));

  // Start menu (or the join flow for /r/CODE). ?solo skips the menu and drives straight away.
  const app = new App(game, document.getElementById('ui')!, store);
  app.start(params.has('solo'));
  // The settings dialog (gear, top right). On document.body: #ui is transformed, which would move a
  // fixed-position gear. Game input stops while it is open, and solo stands still.
  const settingsUi = mountSettings(document.body, store, {
    onOpenChange: (open) => game.setSettingsOpen(open),
    inRun: () => game.mode === 'multi' && game.controllingCar,
  });
  document.getElementById('boot')?.remove();
  const debug = window as unknown as { __game: Game; __app: App; __settings: typeof settingsUi; __store: SettingsStore };
  debug.__game = game;
  debug.__app = app;
  debug.__settings = settingsUi;
  debug.__store = store;

  // Compile everything a drive can show (crash effects, rain, spray, lights) before the first frame that matters: the
  // benchmark's, then the player's. The game does it again when a tier change needs other shaders.
  game.warmCrashEffects();
  if (!forced && choice === 'auto') {
    const checking = notice('Checking your graphics…');
    const p90 = await game.runBenchmark(2.5);
    graphics.setAutoTier(chooseTierFromBenchmark(hintTier, p90, game.gpuTimer.available));
    checking.remove();
  }
}

boot().catch((err: unknown) => {
  // Without this, a startup failure would leave the loading screen up forever.
  notice('KinDrive could not start. Reload the page; if it keeps happening, try an up-to-date Chrome, Edge or Firefox.');
  console.error(err);
});
