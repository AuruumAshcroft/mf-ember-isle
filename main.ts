// EMBER ISLE — the hand-in program (Node 22, standard library only).
// The playable game lives in game/ beside this file: plain static files a
// desktop browser loads offline (index.html and its ES modules, no library,
// no network request). Running this file copies game/ and screenshots/ into
// the output directory and writes dossier.json there, the summary the judge
// reads, built with the vendored make.fun library.
//
// Try it locally first:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

// Walk a tree and count the plain files inside it, folders included — the
// summary printed at the end counts the game and its screenshots the way
// the gate will.
function tallyFiles(dir: string): number {
  let found = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const child = path.join(dir, entry.name);
    if (entry.isDirectory()) found += tallyFiles(child);
    else if (entry.isFile()) found += 1;
  }
  return found;
}

function fileSha256(file: string): string {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function abort(message: string): never {
  console.error(message);
  process.exitCode = 1;
  process.exit(1);
}

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The gate's caps for this bounty: the dossier text itself capped at
// 160 KiB; the game tree under 993 entries and 48 MiB with paths under
// 1000 bytes; at most four screenshots, a quarter megabyte each.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
  screenshots: { max: 4, max_bytes: 262144 },
};

function copyGameTree(): void {
  fs.cpSync(path.join(root, 'game'), path.join(outDir, 'game'), { recursive: true });
}

function copyScreenshots(): void {
  const from = path.join(root, 'screenshots');
  const to = path.join(outDir, 'screenshots');
  fs.mkdirSync(to, { recursive: true });
  if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
}

fs.mkdirSync(outDir, { recursive: true });
if (!fs.existsSync(path.join(root, 'game', 'index.html'))) {
  abort('main.ts: game/index.html is missing — the entry has no page to open.');
}
copyGameTree();
copyScreenshots();

try {
  const dossierFile = path.join(outDir, 'dossier.json');
  fs.writeFileSync(dossierFile, buildDossier(outDir, caps));
  const gameCount = tallyFiles(path.join(outDir, 'game'));
  const shotDir = path.join(outDir, 'screenshots');
  const shotCount = fs.existsSync(shotDir) ? tallyFiles(shotDir) : 0;
  const size = fs.statSync(dossierFile).size;
  console.log(`dossier written: ${gameCount} game files, ${shotCount} screenshots, ${size} bytes, sha256 ${fileSha256(dossierFile)}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  console.error('Fix the entry (usually a file over a cap, or a missing game/index.html) and run again.');
  process.exitCode = 1;
}
