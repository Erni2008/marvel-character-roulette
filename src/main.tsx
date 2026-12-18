import './app/storageNamespace';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import './styles/theme.css';
import './styles/pro.css';
import './styles/custom.css';
import './styles/reveal.css';
import './styles/perf.css';
import './styles/obs.css';
// Load every font face the game uses right away, while the menu is on screen. A face that only
// arrives when a screen first needs it makes the browser re-lay out the whole page mid-animation.
if (document.fonts?.load) {
  const faces = ['italic 900 1em Exo', '600 1em Cond', '700 1em Cond', '800 1em Cond', '900 1em Cond', '400 1em Manrope', '500 1em Manrope', '600 1em Manrope', '700 1em Manrope', '800 1em Manrope'];
  for (const f of faces) void document.fonts.load(f, 'AБ').catch(() => {});
}
// Class icons (✦ ☾ ⚗ ✕ ◎ ⚙) and the few emoji live in system fallback fonts. The first time one is
// laid out, the system has to find and load that font, which froze the crystal reveal for ~35 ms.
// Lay them all out once, invisibly, right after start.
{
  const glyphs = '✦☾⚗✕◎⚙★⚠✓！🎲💡🔊🔒';
  const warm = () => {
    const box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;white-space:nowrap;contain:strict;width:1px;height:1px;overflow:hidden';
    for (const f of ['italic 800 15px Cond', '800 15px Cond', 'italic 900 15px Exo', '600 15px Manrope', '700 15px Manrope'])
      box.insertAdjacentHTML('beforeend', `<span style="font:${f}">${glyphs}</span>`);
    document.body.append(box);
    void box.offsetWidth;
    setTimeout(() => box.remove(), 3000);
  };
  if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2000 });
  else setTimeout(warm, 500);
}
// The card frames, card back and the other UI art are on screen in every round: fetch and decode
// them now, so the first card that flips never waits for its frame (a late image re-lays out the page).
{
  const art = ['art/card-front-neon.webp', 'art/card-back-neon.webp', 'art/card-edge.webp', 'art/rays.webp', 'art/city.webp', 'crystals/basic.webp', 'crystals/titan.webp'];
  const warm = () =>
    art.forEach((a) => {
      const im = new Image();
      im.decoding = 'async';
      im.src = import.meta.env.BASE_URL + a;
      void im.decode?.().catch(() => {});
    });
  if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 1500 });
  else setTimeout(warm, 300);
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// A new build takes over immediately: reload once when the new service worker is in control
// (skipped mid-round so a running guess is never interrupted; the next screen change picks it up).
if ('serviceWorker' in navigator) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    const apply = () => {
      if (reloaded) return;
      reloaded = true;
      location.reload();
    };
    if (/#\/(draw|guess)/.test(location.hash)) window.addEventListener('hashchange', apply, { once: true });
    else apply();
  });
}

// Compile the hero-reveal shaders while the app is idle, so the first reveal plays without a hitch.
setTimeout(() => {
  if (document.documentElement.dataset.motion === 'false') return;
  void import('./components/revealGL').then((m) => m.warmupRevealGL(['crystals/basic.webp', 'crystals/titan.webp'].map((x) => import.meta.env.BASE_URL + x)));
}, 2500);
