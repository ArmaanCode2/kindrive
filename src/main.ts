import { App } from './game/app';
import { BestDrive, BestTeam } from './game/best';
import { Game } from './game/game';
import { Keeper } from './game/keep';
import { SettingsStore } from './game/settings';
import { applyControlSettings, applyGraphicsSettings } from './game/settingsApply';
import { initPhysics } from './physics/physics';
import { ROAD_SEED } from './net/protocol';
import { pickSky } from './world/conditions';
import { bringSkin, loadCar, showCar } from './render/playerModels';
import type { TierName } from './render/quality';
import { saveTier, savedTier } from './render/graphicsCheck';
import { createRenderer } from './render/scene';
import { chooseTierFromBenchmark, gpuTierHint, readGpuName } from './render/tierDetect';
import { DENSEST_SKIP, setTrafficDensityOverride } from './traffic/conveyor';
import { button } from './ui/dom';
import { CAR_IDS, type CarId } from './vehicle/cars';
import type { mountSettings } from './ui/settings/index';

const TIER_NAMES: TierName[] = ['low', 'mid', 'high'];
const params = new URLSearchParams(location.search);

/** ?tier=low|mid|high forces a tier for this visit (never saved); null otherwise. */
function urlTier(): TierName | null {
  const fromUrl = params.get('tier');
  return fromUrl && (TIER_NAMES as string[]).includes(fromUrl) ? (fromUrl as TierName) : null;
}

/** localStorage, or null where storage is blocked (private mode, sandboxed iframes). */
function settingsStorage(): Storage | null {
  try {
    const s = window.localStorage;
    s.getItem('kindrive.settings'); // throws when blocked
    return s;
  } catch {
    return null;
  }
}

/** Closes the settings, once they are there. */
let closeSettings = (): void => {};

/** Show a message over the game; also takes down the loading screen so the message is visible. `again`: with a button to load the page anew. */
function notice(text: string, again = false): HTMLDivElement {
  document.getElementById('boot')?.remove();
  if (again) closeSettings(); // they lie over everything, and nothing under them can be clicked
  const el = document.createElement('div');
  el.className = 'notice';
  el.append(text);
  document.getElementById('overlay')!.appendChild(el);
  if (again) {
    const b = button('Reload', 'btn primary', () => location.reload());
    el.append(b);
    b.focus(); // (only once it is on the page)
  }
  return el;
}

/** What the loading screen says and how far its line is (index.html). */
const step = (text: string, share: number): void => (window as unknown as { __boot?: (text: string, share: number) => void }).__boot?.(text, share);

/** The browser has drawn what is on the page now (or does not draw at all: a tab in the background). */
const painted = (): Promise<void> => new Promise((resolve) => {
  const late = setTimeout(resolve, 200);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(late); resolve(); }, 0));
});
/** The shaders take this long at most before the game starts without waiting for them. Whoever starts too early makes the page stand still until they are done: some 10 s in a fresh browser on a slow computer. */
const COMPILE_MS = 30_000;

/** Reload by itself, but never twice within a minute (index.html does the same for a file that did not come). */
function reloadOnce(): void {
  try {
    if (Date.now() - (Number(sessionStorage.getItem('kindrive.reloadedAt')) || 0) < 60_000) return;
    sessionStorage.setItem('kindrive.reloadedAt', String(Date.now()));
  } catch {
    return;
  }
  location.reload();
}

/** The car to begin with: `chosen`, or if its file does not come, any other. The rest come behind the menu (Game.otherCars). */
async function firstCar(chosen: CarId, renderer: Parameters<typeof bringSkin>[0]): Promise<void> {
  let why: unknown;
  for (const id of [chosen, ...CAR_IDS.filter((other) => other !== chosen)]) {
    try {
      await loadCar(id, 2);
      await bringSkin(renderer, id, 2); // (only cars with pictures have any; the finer ones come with its finer shapes)
      showCar(id);
      return;
    } catch (err) {
      why = err;
    }
  }
  throw why;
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
    notice('The graphics driver was reset. Reload to go on: in a room you get your car back if you are quick.', true);
  });
  renderer.domElement.addEventListener('webglcontextrestored', reloadOnce);
  // Player settings (P3): one store, saved in localStorage; it migrates the old F4 tier key.
  const storage = settingsStorage(), keeper = new Keeper(storage);
  keeper.forgetOld(); // before anything of it is read
  const store = new SettingsStore(storage);
  const car = firstCar(store.get().driving.car, renderer).then(() => null, (err: unknown) => ({ err }));
  step('Starting the engine…', 0.82);
  try {
    await initPhysics();
  } catch (err) {
    notice('The physics did not load. Check your connection and reload; if it keeps happening, try an up-to-date Chrome, Edge or Firefox.', true);
    console.error(err);
    return;
  }
  const noCar = await car;
  if (noCar) {
    notice('A part of the game did not load. Check your connection and reload.', true);
    console.error(noCar.err);
    return;
  }
  step('Building the road…', 0.88);
  await painted();

  // Debug switches for the P1 exit check: ?traffic=dense and ?internal=720.
  const dense = params.get('traffic') === 'dense';
  if (dense) setTrafficDensityOverride(DENSEST_SKIP);
  const internal = Number(params.get('internal'));

  const gpuName = readGpuName(renderer.getContext() as WebGL2RenderingContext);
  // The graphics check of an earlier visit, or a guess from the card's name.
  const where = `${gpuName} ${screen.width}x${screen.height}x${devicePixelRatio}`;
  const checked = savedTier(storage, where, Date.now()), hintTier = checked ?? gpuTierHint(gpuName);
  const forced = urlTier();
  const choice = store.get().graphics.tier;
  const game = new Game(renderer, ROAD_SEED, forced ?? (choice === 'auto' ? hintTier : choice), gpuName);
  game.tierSource = forced || choice !== 'auto' ? 'manual' : 'auto';
  // Without pictures nothing would turn the engine down any more.
  renderer.domElement.addEventListener('webglcontextlost', () => game.sound.stop());
  game.denseTraffic = dense;
  game.best = new BestDrive(storage);
  game.bestTeam = new BestTeam(storage);
  const [weather, time] = (params.get('sky') ?? '').split('-');
  game.debugSky = pickSky({ weather, time });
  // Every visit drives through its own weather and traffic; ?seed=7 repeats one.
  game.sim.soloSeed = params.has('seed') ? Number(params.get('seed')) | 0 : crypto.getRandomValues(new Int32Array(1))[0];
  if (internal > 0) game.fixedInternalHeight = internal;
  game.applySettings(store.get());
  store.subscribe((s) => game.applySettings(s));
  window.addEventListener('pagehide', () => game.keepBest());
  const graphics = applyGraphicsSettings(game, store, { autoTier: hintTier, sessionTier: forced });
  applyControlSettings(game.input, store);
  game.onTierOverride = () => graphics.cycleTier();
  const resize = () => game.resize(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);

  // Start menu (or the join flow for /r/CODE). ?solo skips the menu and drives straight away.
  const app = new App(game, document.getElementById('ui')!, store);
  app.start(params.has('solo'));
  document.getElementById('boot')?.remove();
  const debug = window as unknown as { __game: Game; __app: App; __settings: ReturnType<typeof mountSettings>; __store: SettingsStore };
  debug.__game = game;
  debug.__app = app;
  debug.__store = store;
  // How long this browser keeps all that (game/keep.ts): asked once, in the menu. Whoever drives already (a link with ?solo, a reload in a room) is
  // asked when they are back there. Not a browser that a test drives, unless it asks for it with ?keep: it would have to answer every time.
  const askWhenInMenu = (ask: () => void): void => {
    if (!keeper.asks || (navigator.webdriver && !params.has('keep'))) return;
    if (game.mode === 'menu') ask(); else setTimeout(() => askWhenInMenu(ask), 1000);
  };
  // The game is open as long as somebody sees it, and it counts from the last time.
  const seen = (): void => { if (!document.hidden) keeper.stillHere(); };
  setInterval(seen, 10 * 60_000);
  window.addEventListener('pagehide', () => keeper.stillHere());
  // The settings dialog (gear, top right), a file of its own that comes now. On document.body: #ui is transformed, which would
  // move a fixed-position gear. Game input stops while it is open, and solo stands still.
  const settings = (tries: number): void => {
    import('./ui/settings/index').then((m) => {
      debug.__settings = m.mountSettings(document.body, store, {
        onOpenChange: (open) => game.setSettingsOpen(open),
        inRun: () => game.mode === 'multi' && game.controllingCar,
        keeper,
      });
      closeSettings = debug.__settings.close;
      askWhenInMenu(() => m.askKeep(document.body, keeper, (open) => game.setSettingsOpen(open)));
    }, (err: unknown) => { console.error(err); if (tries > 1) setTimeout(() => settings(tries - 1), 10_000); });
  };
  settings(5);

  // Compile everything a drive can show (crash effects, rain, spray, lights) before the first frame: beside the page, with
  // the menu already up. The game does it again when a tier change needs other shaders.
  const waiting = notice('Getting the road ready…');
  await painted();
  try {
    await Promise.race([game.compileAhead(), new Promise((resolve) => setTimeout(resolve, COMPILE_MS))]);
    if (!renderer.getContext().isContextLost()) game.warmCrashEffects();
  } catch (err) {
    console.error(err); // only a head start: the game compiles what it needs when it needs it
  }
  waiting.remove();
  if (renderer.getContext().isContextLost()) return; // its message is up
  renderer.setAnimationLoop((now) => game.frame(now));
  app.roadReady();
  // Not for somebody who drives already (a reload in the middle of a run): it would hold their car.
  if (!forced && choice === 'auto' && !checked && game.mode === 'menu') {
    const checking = notice('Checking your graphics…');
    const { p90, whole } = await game.runBenchmark(2.5);
    const tier = chooseTierFromBenchmark(hintTier, p90, game.gpuTimer.available);
    graphics.setAutoTier(tier);
    // Not when the player was faster: half a check has not seen the car from inside, and would count for a week.
    if (whole && Number.isFinite(p90)) saveTier(storage, where, tier, Date.now());
    checking.remove();
  }
}

boot().catch((err: unknown) => {
  // Without this, a startup failure would leave the loading screen up forever.
  notice('KinDrive could not start. Reload the page; if it keeps happening, try an up-to-date Chrome, Edge or Firefox.', true);
  console.error(err);
});
