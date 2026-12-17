/**
 * Heroes whose art reads small on the card (wide wings/weapons, or lots of empty space),
 * enlarged a little. `origin` is the point that stays put (y in % of the art box):
 * 100 keeps the feet on the floor, a small value keeps the head in frame for waist-up art.
 */
/** `y` (optional) moves the art down by that % of the frame height. */
const table: Record<string, { scale: number; origin: number; y?: number }> = {
  'hero-137.webp': { scale: 1.6, origin: 75 }, // Annihilus: wide wings
  'spider-woman.webp': { scale: 1.18, origin: 100, y: 29 }, // #042 Black Widow (Claire Voyant): small figure
  'hero-140.webp': { scale: 1.2, origin: 100 }, // Serpent: hammer + cloak
  'hero-150.webp': { scale: 2.15, origin: 14 }, // Warhead
  'hero-151.webp': { scale: 1.18, origin: 10 }, // Gentle
  'hero-166.webp': { scale: 1.2, origin: 100 }, // Omega Red: wide pose
  'hero-185.webp': { scale: 1.35, origin: 0, y: 8 }, // Black Panther (Civil War): grows downward so the cut legs leave the frame
  'hero-186.webp': { scale: 1.22, origin: 85 }, // Ronin: wide pose
  'hero-165.webp': { scale: 1.2, origin: 100 }, // Sauron
  'hero-192.webp': { scale: 1.1, origin: 0, y: 8 }, // Black Widow (Deadly Origin): lower in the frame
  'hero-194.webp': { scale: 1.2, origin: 100 }, // Bong
  'hero-213.webp': { scale: 1.35, origin: 100 }, // M'Baku: small figure
  'hero-232.webp': { scale: 1.3, origin: 100 }, // Lizard: crouched
  'hero-236.webp': { scale: 1.5, origin: 70 }, // The Spot: lying down, wide
  'hero-237.webp': { scale: 1.3, origin: 40 }, // Morbius: bust
};

export function artScale(imagePath: string) {
  return table[imagePath.split('/').pop() ?? ''];
}
