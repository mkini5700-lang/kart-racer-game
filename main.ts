// Wobblewheel Grand Prix — entry hand-in program (Node 22, stdlib only).
//
// The game itself is the static site under game/ (game/index.html plus
// classic scripts in game/src/, no build step, no network). This program
// hands the entry in: it copies game/ and screenshots/ from beside this
// file to /output and writes /output/dossier.json with buildDossier from
// the vendored make.fun library (vendor/makefun-game.ts, unchanged).
//
// Play it by opening game/index.html in a desktop browser. Outside the
// grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The run is deliberately paranoid, because a silent half-copy would only
// surface as a refused entry: preflight names obvious problems before
// anything is copied, stale output from an earlier run is removed first so
// deleted game files cannot linger in the hand-in, and the finished
// dossier is parsed back and cross-checked against what was copied.

import {
  chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps: the dossier text cap shapes the bytes written; the
// rest refuse an entry the scorer would refuse (more than 4 screenshots or
// one over 256 KiB, more than 993 entries in game/, 48 MiB of game files,
// or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Every file under a directory, as paths relative to it, sorted. */
function walk(dir: string, prefix = ''): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(join(dir, name)).isDirectory()) found.push(...walk(join(dir, name), rel));
    else found.push(rel);
  }
  return found;
}

/** Preflight: name every obvious problem before copying anything, so a
 *  local run says what to fix instead of failing inside the dossier. */
function preflight(): string[] {
  const problems: string[] = [];
  if (!existsSync(join(here, 'game', 'index.html'))) {
    problems.push('game/index.html is missing');
  } else {
    const gameFiles = walk(join(here, 'game'));
    if (gameFiles.length > caps.game_max_files!) {
      problems.push(`game/ holds ${gameFiles.length} files (max ${caps.game_max_files})`);
    }
    const gameBytes = gameFiles.reduce(
      (sum, rel) => sum + statSync(join(here, 'game', rel)).size, 0);
    if (gameBytes > caps.game_max_bytes!) {
      problems.push(`game/ is ${gameBytes} bytes (max ${caps.game_max_bytes})`);
    }
  }
  const shotsDir = join(here, 'screenshots');
  if (!existsSync(shotsDir)) {
    problems.push('screenshots/ is missing');
    return problems;
  }
  const shots = readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort();
  if (shots.length < 3 || shots.length > 4) {
    problems.push(`screenshots/ holds ${shots.length} files (want 3 or 4)`);
  }
  for (const name of shots) {
    const bytes = statSync(join(shotsDir, name)).size;
    if (bytes > 262144) problems.push(`screenshots/${name} is ${bytes} bytes (max 262144)`);
    if (!/\.(png|jpe?g)$/i.test(name)) problems.push(`screenshots/${name} is not a PNG or JPEG`);
  }
  return problems;
}

const problems = preflight();
if (problems.length > 0) {
  for (const problem of problems) console.error(`main.ts: ${problem}`);
  process.exitCode = 1;
} else {
  // Clear any previous hand-in so removed/renamed files cannot linger.
  rmSync(join(out, 'game'), { recursive: true, force: true });
  rmSync(join(out, 'screenshots'), { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

  try {
    const dossier = buildDossier(out, caps);
    const dossierPath = join(out, 'dossier.json');
    writeFileSync(dossierPath, dossier);
    chmodSync(dossierPath, 0o644);

    // Verify what actually landed: the dossier parses, carries one image
    // per screenshot, and the copied game tree matches the source tree.
    const parsed = JSON.parse(readFileSync(dossierPath, 'utf8')) as {
      images?: unknown[];
    };
    const shots = readdirSync(join(out, 'screenshots')).sort();
    const sourceFiles = walk(join(here, 'game'));
    const copiedFiles = walk(join(out, 'game'));
    if (!Array.isArray(parsed.images) || parsed.images.length !== shots.length) {
      throw new Error(
        `dossier carries ${parsed.images?.length ?? 'no'} images for ${shots.length} screenshots`);
    }
    if (JSON.stringify(sourceFiles) !== JSON.stringify(copiedFiles)) {
      throw new Error('copied game/ tree does not match the source game/ tree');
    }
    const gameBytes = copiedFiles.reduce(
      (sum, rel) => sum + statSync(join(out, 'game', rel)).size, 0);
    console.log(
      `Wobblewheel Grand Prix handed in: game/ (${copiedFiles.length} files, ` +
      `${gameBytes} bytes) + ${shots.length} screenshots (${shots.join(', ')}) ` +
      `+ dossier.json (${Buffer.byteLength(dossier)} bytes, verified) -> ${out}`,
    );
  } catch (err) {
    if (err instanceof DossierError) {
      // buildDossier stops at its first refusal; a local run is where that
      // message is readable, so print it plainly and fail.
      console.error(`main.ts: no dossier.json written: ${err.message}`);
    } else {
      console.error(`main.ts: hand-in verification failed: ${(err as Error).message}`);
    }
    process.exitCode = 1;
  }
}
