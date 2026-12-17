/**
 * Test copies of the game are served from the same origin as the real one
 * (erni2008.github.io/<repo>/), and browsers share localStorage per origin. Any copy that is not
 * the main site keeps its saved game, settings and stats under its own prefix, so testing never
 * touches the real game's data. The main site and local development use plain keys (unchanged).
 * Imported first in main.tsx, before any module reads storage.
 */
const base = import.meta.env.BASE_URL;
const ns = base !== '/' && base !== '/marvel-character-roulette/' ? `${base}:` : '';
if (ns && typeof Storage !== 'undefined') {
  const p = Storage.prototype,
    get = p.getItem,
    set = p.setItem,
    remove = p.removeItem;
  p.getItem = function (k: string) {
    return get.call(this, ns + k);
  };
  p.setItem = function (k: string, v: string) {
    set.call(this, ns + k, v);
  };
  p.removeItem = function (k: string) {
    remove.call(this, ns + k);
  };
}
export {};
