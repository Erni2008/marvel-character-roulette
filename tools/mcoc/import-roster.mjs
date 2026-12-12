#!/usr/bin/env node
/**
 * Imports the Marvel Contest of Champions roster from MCOCHUB (https://mcochub.insaneskull.com).
 *
 *  - Names come from the public champion list page (/champions), which robots.txt allows.
 *  - Class comes from each public champion page's schema.org metadata (fetched only for new champions).
 *  - Portraits come from /images/champions/<id>, which MCOCHUB documents as keyless and free to embed
 *    (256x256 transparent). Credit: "Champion data & portraits: MCOCHUB" is shown in the app.
 *  - The keyed /api/v1 is NOT used, so no credential is needed or exposed. /data/ and /api/ are skipped
 *    because robots.txt disallows them.
 *
 * Incremental: re-run any time (`npm run mcoc:update`) to add newly released champions; existing
 * classes and downloaded portraits are reused. Requests are sequential and throttled.
 *
 * Output: src/domain/mcoc/roster.json and public/mcoc/champions/<id>.(webp|png)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = 'https://mcochub.insaneskull.com';
const OUT = join(ROOT, 'src/domain/mcoc/roster.json');
const IMG_DIR = join(ROOT, 'public/mcoc/champions');
const UA = 'character-roulette-roster-import/1.0 (offline roulette app; credits MCOCHUB)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = new Set(process.argv.slice(2));
const noImages = args.has('--no-images');

async function get(url, kind = 'text') {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return kind === 'buffer' ? Buffer.from(await res.arrayBuffer()) : await res.text();
    } catch (e) {
      if (attempt === 3) throw new Error(`${url}: ${e.message}`);
      await sleep(1500 * attempt);
    }
  }
}

function parseLabels(html) {
  // The champion filter on /champions embeds {"id":"Name",...} for the whole roster.
  for (const m of html.matchAll(/labels: JSON\.parse\('(.*?)'\)/g)) {
    const json = m[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\([^"\\bfnrt])/g, '$1');
    const data = JSON.parse(json);
    if (Object.keys(data).length > 50) return data;
  }
  throw new Error('Champion list not found on /champions — the page layout may have changed.');
}

function decode(s) {
  return s.replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
}

const CLASSES = ['cosmic', 'mystic', 'science', 'mutant', 'skill', 'tech'];
function parseChampionPage(html) {
  const cls = html.match(/is an? (Cosmic|Mystic|Science|Mutant|Skill|Tech) class champion(?: \((\d{4})\))?/i);
  const featured = html.match(/"image":"(https:\\?\/\\?\/mcochub\.insaneskull\.com\\?\/storage\\?\/featured\\?\/[^"]+)"/);
  return {
    class: cls ? cls[1].toLowerCase() : undefined,
    year: cls?.[2] ? Number(cls[2]) : undefined,
    full: featured ? featured[1].replace(/\\\//g, '/') : undefined,
  };
}

function localFile(id) {
  for (const ext of ['webp', 'png']) if (existsSync(join(IMG_DIR, `${id}.${ext}`))) return `mcoc/champions/${id}.${ext}`;
  return null;
}

async function main() {
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { champions: [] };
  const known = new Map(prev.champions.map((c) => [c.id, c]));
  console.log('Fetching roster list…');
  const labels = parseLabels(await get(`${BASE}/champions`));
  const ids = Object.keys(labels);
  console.log(`MCOCHUB lists ${ids.length} champions (${ids.filter((id) => !known.has(id)).length} new).`);

  const champions = [];
  for (const [i, id] of ids.entries()) {
    const old = known.get(id);
    let meta = old ? { class: old.class, year: old.year, full: old.fullUrl } : null;
    if (!meta?.class) {
      await sleep(350);
      const page = await get(`${BASE}/champions/${encodeURIComponent(id)}`).catch((e) => (console.warn(e.message), null));
      meta = page ? parseChampionPage(page) : {};
      process.stdout.write(`\r  details ${i + 1}/${ids.length} ${id.padEnd(32)}`);
    }
    champions.push({
      id,
      name: decode(labels[id]),
      class: CLASSES.includes(meta.class) ? meta.class : undefined,
      year: meta.year,
      portraitUrl: `${BASE}/images/champions/${id}`,
      fullUrl: meta.full,
    });
  }
  process.stdout.write('\n');

  let downloaded = 0,
    failed = [];
  if (!noImages) {
    mkdirSync(IMG_DIR, { recursive: true });
    for (const c of champions) {
      if (localFile(c.id)) continue;
      await sleep(200);
      const buf = await get(c.portraitUrl, 'buffer').catch(() => null);
      // Keep only real images: WebP (RIFF....WEBP) or PNG (transparent portraits come in both).
      const ext = !buf || buf.length < 512 ? null : buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP' ? 'webp' : buf.subarray(1, 4).toString() === 'PNG' ? 'png' : null;
      if (ext) {
        writeFileSync(join(IMG_DIR, `${c.id}.${ext}`), buf);
        downloaded++;
        process.stdout.write(`\r  portraits +${downloaded} ${c.id.padEnd(32)}`);
      } else failed.push(c.id);
    }
    process.stdout.write('\n');
  }
  for (const c of champions) c.local = localFile(c.id) ?? undefined;

  champions.sort((a, b) => a.name.localeCompare(b.name));
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(
    OUT,
    JSON.stringify({ source: BASE, credit: 'MCOCHUB', importedAt: new Date().toISOString(), count: champions.length, champions }, null, 1) + '\n',
  );
  console.log(`Saved ${champions.length} champions → ${OUT}`);
  console.log(`Portraits: ${champions.filter((c) => c.local).length} local, ${downloaded} new, ${failed.length} unavailable${failed.length ? ': ' + failed.join(', ') : ''}`);
  console.log(`Classified: ${champions.filter((c) => c.class).length}/${champions.length}`);
}

main().catch((e) => {
  console.error(`Import failed: ${e.message}\nThe existing roster.json was left untouched.`);
  process.exit(1);
});
