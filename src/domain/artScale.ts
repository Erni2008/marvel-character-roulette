/**
 * Heroes whose art reads small on the card (wide wings/weapons, or lots of empty space),
 * enlarged a little. `origin` is the point that stays put (y in % of the art box):
 * 100 keeps the feet on the floor, a small value keeps the head in frame for waist-up art.
 */
const table: Record<string, { scale: number; origin: number }> = {
  'hero-137.webp': { scale: 1.6, origin: 75 }, // Annihilus: wide wings
  'hero-140.webp': { scale: 1.2, origin: 100 }, // Serpent: hammer + cloak
  'hero-150.webp': { scale: 1.9, origin: 15 }, // Warhead
  'hero-151.webp': { scale: 1.18, origin: 10 }, // Gentle
  'hero-166.webp': { scale: 1.2, origin: 100 }, // Omega Red: wide pose
  'hero-185.webp': { scale: 1.3, origin: 4 }, // Black Panther (Civil War): grows downward so the cut legs leave the frame
  'hero-186.webp': { scale: 1.22, origin: 85 }, // Ronin: wide pose
};

export function artScale(imagePath: string) {
  return table[imagePath.split('/').pop() ?? ''];
}
