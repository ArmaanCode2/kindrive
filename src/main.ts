import { Game } from './game/game';
import { initPhysics } from './physics/physics';
import { createRenderer } from './render/scene';

async function boot(): Promise<void> {
  const container = document.getElementById('app')!;
  const renderer = createRenderer(container);
  if (!renderer) {
    document.getElementById('overlay')!.innerHTML =
      '<div class="notice">Your browser is drawing 3D graphics without the graphics hardware, so the game would be a slideshow. ' +
      'Turn on hardware acceleration in your browser settings (Chrome: Settings → System), then reload.</div>';
    return;
  }
  await initPhysics();
  const game = new Game(renderer, 20261211, 'mid');
  const resize = () => game.resize(window.innerWidth, window.innerHeight, game.tier.renderScale);
  resize();
  window.addEventListener('resize', resize);
  renderer.setAnimationLoop((now) => game.frame(now));
  (window as unknown as { __game: Game }).__game = game;
}

void boot();
