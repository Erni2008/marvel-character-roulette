import { isMcocImage } from './faceFocus';

/**
 * Hero arts that are NOT full-length: legs (or more) cut off by the image edge, or the art is not
 * the hero at all. Measured from each art's alpha channel (opaque or feathered pixels at the bottom of the figure,
 * see tools/full-body.py), then checked by eye — feet merely touching the edge count as full.
 * These heroes are revealed on cards; only full-length heroes get the crystal + 3D location reveal.
 */
const CROPPED = new Set([
  'absorbing-man', 'america-chavez', 'bishop', 'cosmic-ghost-rider', 'count-nefaria', 'dani-moonstar',
  'dark-suit', 'doctor-doom', 'doctor-octopus', 'doctor-strange', 'ebony-maw', 'enchantress', 'ghost-rider',
  'gold-circuit', 'guardian', 'hero-117', 'hero-141', 'hero-156', 'isophyne', 'jack-o-lantern',
  'karolina-dean', 'lady-deathstrike', 'mastermind', 'medusa', 'minotaur', 'mohawk-witch', 'mysteria',
  'nebula', 'nimrod', 'prowler', 'punisher', 'red-skull', 'sentinel', 'shocker', 'spiral', 'swordsman',
  'the-hood', 'wong',
  // legs faded out inside the art itself (soft alpha fade instead of a hard cut)
  'hero-122', 'hero-133', 'hero-135', 'hero-143', 'hero-144', 'hero-145', 'hero-149', 'hero-151',
  'hero-152', 'hero-153', 'hero-154', 'hero-155', 'hero-157', 'hero-159', 'hero-160', 'hero-161', 'hero-162',
  'hero-163', 'hero-164', 'hero-165', 'hero-169', 'hero-171', 'hero-172', 'hero-173', 'hero-174', 'hero-177',
  'hero-178', 'hero-181', 'hero-183', 'hero-185', 'hero-188', 'hero-189', 'hero-190', 'hero-191', 'hero-194',
  'hero-195', 'hero-197', 'hero-199', 'hero-200', 'hero-202', 'hero-204', 'hero-207', 'hero-214', 'hero-215',
  'hero-222', 'hero-223', 'hero-224', 'hero-228', 'hero-231', 'hero-234', 'hero-237', 'hero-239', 'hero-241',
  'hero-245', 'hero-251', 'hero-252', 'hero-254', 'hero-257',
  // cut at the sides or the top (wings, cape, board, staff, glow run off the image)
  'squirrel-girl', // waist-up art
  'wasp-dark', 'hulkling', 'screen-robot', 'hero-125', 'mordo', 'hero-127',
  // wrong art (a sword / an anvil instead of the hero) — never put them on the big stage
  'hero-170', 'hero-255',
]);

/** True when the hero's art shows the whole figure, head to feet. Unknown or custom art → false. */
export function isFullBody(imagePath: string | undefined | null): boolean {
  if (!imagePath || isMcocImage(imagePath)) return false;
  const m = /(?:^|\/)characters\/([^/]+)\.webp$/.exec(imagePath);
  return !!m && !CROPPED.has(m[1]);
}

/** Arts cut at the left/right edges that still go on the big stage: the width (share of the art)
 *  over which the cut-off cape is faded out so no straight edge shows. */
const SIDE_FADE: Record<string, number> = {
  'black-panther-dark': 0.09, // Supreme Symbiote: cape tendrils run off both sides
  'moon-knight': 0.05, // the staff runs off both sides
};
export function sideFade(imagePath: string | undefined | null): number {
  const m = imagePath && /(?:^|\/)characters\/([^/]+)\.webp$/.exec(imagePath);
  return (m && SIDE_FADE[m[1]]) || 0;
}
