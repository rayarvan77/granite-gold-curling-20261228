// Granite & Gold — Championship Curling.
// Entry point for the make.fun game bounty (Node 22, standard library only).
//
// The playable game lives beside this file in game/ as plain static files:
// game/index.html plus its stylesheet and ES modules, no build step, no
// library, and no network request at play time. This program hands the entry
// in: it copies game/ and screenshots/ into the output directory and writes
// dossier.json there using the vendored make.fun library, which summarises
// the source tree and screenshots for the judge.
//
// Run it locally the same way the grader does, with MAKEFUN_OUTPUT_DIR
// standing in for /output outside the grader's container:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// To play instead, serve game/ with any static server, e.g.
//   python3 -m http.server 8080 --directory game
// and open http://localhost:8080 in a desktop browser.

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps mirror the scorer's own limits: dossier text budget, at most four
// screenshots of at most 256 KiB each, and generous bounds on the game tree.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntry(): void {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }
}

function writeDossier(): boolean {
  try {
    writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
    return true;
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    // buildDossier stops at its first refusal; locally this message is where
    // an over-cap screenshot or a missing index.html shows up before submit.
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    console.error('main.ts: check screenshots/ (3-4 PNG/JPEG, each <= 262144 bytes) and game/index.html.');
    process.exitCode = 1;
    return false;
  }
}

const TITLE = 'Granite & Gold — Championship Curling';

function screenshotCount(): number {
  const dir = join(here, 'screenshots');
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((name) => !name.startsWith('.')).length;
}

copyEntry();
if (writeDossier()) {
  console.log(`${TITLE}: game/, ${screenshotCount()} screenshots and dossier.json written to ${out}`);
}
