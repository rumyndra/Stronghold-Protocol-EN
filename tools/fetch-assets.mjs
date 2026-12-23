#!/usr/bin/env node
// Downloads, post-processes and indexes every art/audio/font asset the game
// needs, from community dumps of the official client (research 07):
//   public/assets/**   images, Spine models, audio   (git-ignored)
//   public/fonts/**    Bender / Novecento (.otf/.ttf + .woff2) and fonts.css
//   data/assets.json   manifest used by the client (schema: docs/ASSETS.md)
//
// Enemy models no dump carries get another enemy's model (ASSETS.md "Enemy
// aliases"); the official ones the local client has (tools/local-extract/
// extract.py ENEMY_SPINES, optional) are added as `spineLocal` from the
// committed tools/assets/local-enemy-spines.json — never from the disk, so the
// manifest is the same with or without the extraction. The token (summon)
// models no dump carries (extract.py TOKEN_SPINES) likewise, from
// tools/assets/local-token-spines.json (ASSETS.md "Token models from the local
// client"). --local-spines rewrites both files from the extracted models (after
// a game update).
//
// Idempotent: existing files with the right size are skipped, so re-running is
// cheap. Downloads use ~16 parallel connections, 3 retries per direct source,
// a jsDelivr fallback and an opt-in GitHub proxy (one short attempt per URL).
// HTTP(S)_PROXY is picked up by restarting once with NODE_USE_ENV_PROXY=1
// (Node >=22.21 or >=24). An older Node warns and fetches directly, as before.
// Spine atlases get `size:` (and `pma: true` for enemies); every skeleton is
// parsed to resolve animation roles.
//
// The committed data/assets.json never shrinks by accident: an entry whose files
// are missing here is left out of a rebuilt manifest, so a run on a machine where
// some downloads failed (or whose upstream index lost them) would drop entries
// every other install still has. The run then keeps the current manifest, lists
// the entries it would drop and exits 1; --allow-shrink (or --prune) writes the
// smaller manifest.
//
// Every leaf the plan had resolved but no alternative of which is on disk is also
// reported on its own line — `[assets] N leaves dropped: no alternative on disk
// (…, audio.sfx.units.some_char.attack, …)` — and kept as `droppedLeaves` in the
// report, whether or not it shrinks the committed manifest: such a leaf is an
// entry the client loses (a sound that never plays), not a URL it falls back
// from. --strict (or SP_ASSETS_STRICT=1) turns those drops into exit code 1 for
// CI and packaging runs; by default the run only warns. No file is downloaded,
// dropped or kept differently either way, and a run whose files are all present
// produces the same manifest byte for byte.
//
// Beyond research 07's ids the plan covers what data/*.json adds: spawnable
// enemies / tokens (data/enemies.json, data/tokens.json), the 自选 owned-6★ picks
// of data/backups.json `units` (art from 07's URL patterns) and their summons
// (`tokens`), and the module type icons of every module in data/chess.json /
// data/backups.json (manifest `modules`).
//
// --add-only: for a checkout whose public/assets / public/fonts are shared with
// another one (a git worktree): download only the files missing on disk, never
// re-download, rewrite or delete an existing file (atlases already on disk are
// left as they are; fonts are not rebuilt — the manifest keeps its current
// `fonts`).
//
// Usage: node tools/fetch-assets.mjs [--concurrency=16] [--force] [--offline]
//                                    [--dry-run] [--refresh-index] [--prune]
//                                    [--allow-shrink] [--add-only] [--strict]
//                                    [--local-spines] [--no-optional-voice] [--help]

import { readFile, writeFile, mkdir, rename, readdir, unlink } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Downloader } from './assets/downloader.mjs';
import { restartForEnvProxy } from './assets/env-proxy.mjs';
import { MirrorPolicy, selectDownloadSource, validateSource } from './assets/network.mjs';
import { normalizeProxyPrefix } from './assets/sources.mjs';
import { loadIndexes } from './assets/cache.mjs';
import { indexAudio, VOICE_DIRS } from './assets/audio.mjs';
import { buildPlan, charModesFromIndex, VOICE_OPTIONAL_TREES } from './assets/plan.mjs';
import {
  processModels, findLocalEnemyModels, findLocalTokenModels, localSpineMeta, loadLocalSpines, LOCAL_ENEMY_SPINES_FILE,
  LOCAL_TOKEN_SPINES_FILE, LOCAL_ENEMY_SPINE_DIR, LOCAL_TOKEN_SPINE_DIR,
} from './assets/spine.mjs';
import { collectLeaves, downloadLeaves, resolveTemplate, totalBytes, contentHash, droppedEntries, MANIFEST_VERSION } from './assets/manifest.mjs';
import { fontJobs, buildFonts } from './assets/fonts.mjs';
import { statsTemplateJobs } from './assets/stats-template.mjs';
import { skelParserAvailable } from './assets/skel.mjs';
import { SourceVerifier } from './assets/source-verifier.mjs';
import { versionAssetData, presentationUnion, addManifestEntries } from './assets/versions.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'public', 'assets');
const FONTS = join(ROOT, 'public', 'fonts');
const CACHE = join(ROOT, '.cache');
const MANIFEST = join(ROOT, 'data', 'assets.json');
const REPORT = join(CACHE, 'assets-report.json');
/**
 * The local-client model overlays (spineLocal): the committed metadata file, where extract.py writes the models (under
 * public/assets), how to find them, and the file's `about` line.
 */
const LOCAL_SPINE_KINDS = {
  enemy: {
    file: LOCAL_ENEMY_SPINES_FILE, dir: LOCAL_ENEMY_SPINE_DIR, find: findLocalEnemyModels, what: 'enemy',
    about: 'Spine metadata of the enemy models only the local client has (tools/local-extract/extract.py ENEMY_SPINES); '
      + 'data/assets.json enemies[id].spineLocal. Written by node tools/fetch-assets.mjs --local-spines (docs/ASSETS.md "Enemy aliases").',
  },
  token: {
    file: LOCAL_TOKEN_SPINES_FILE, dir: LOCAL_TOKEN_SPINE_DIR, find: findLocalTokenModels, what: 'token',
    about: 'Spine metadata of the token (summon) models only the local client has (tools/local-extract/extract.py TOKEN_SPINES); '
      + 'data/assets.json tokens[id].spineLocal. Written by node tools/fetch-assets.mjs --local-spines (docs/ASSETS.md "Token models from the local client").',
  },
};

const HELP = `Usage: node tools/fetch-assets.mjs [options]
  --concurrency=N   parallel downloads (default 16)
  --asset-source=M  direct (default) or mirror (opt-in; no public-IP lookup)
  --force           re-download files even when present
  --source-snapshot=PATH verify raw bytes against pinned Git trees in a JSON snapshot
                    (incompatible with --offline / --add-only / --local-spines)
  --offline         no network: post-process what is on disk and rebuild data/assets.json
  --dry-run         print the plan and exit
  --refresh-index   re-download the audio_data.json / charword_table.json / models_data.json indexes
  --voice-lang=cn   the dub of audio.voice (the 中文 voice setting): cn (default) | jp | en | kr
                    (audio.voiceJp, the 日本語 setting, is always the JP dub: both trees are planned)
  --voice-all       plan every official voice slot, including the prep-only lines no battle plays
                    (干员报到 / 编入队伍 / 任命队长; 360 files / 19.3 MB more per run — off by default)
  --no-optional-voice
                    only the --voice-lang dub and audio.voiceJp: skip the English, Korean and
                    own-language trees (audio.voiceEn, audio.voiceKr, audio.voiceNative)
  --prune           delete files under public/assets that the manifest no longer references
                    (public/assets/local/** of tools/local-extract is never deleted); implies --allow-shrink
  --allow-shrink    write data/assets.json even when it loses entries the current one has
                    (without it such a run keeps the current manifest, lists the entries and exits 1)
  --strict          exit 1 when a leaf was dropped for having no file on disk (the report's
                    droppedLeaves: an entry the plan resolved and the client would lose, e.g. a
                    sound that never plays); by default such a drop is only reported
  --add-only        download only files missing on disk; never re-download, rewrite or delete an existing
                    file, no font rebuild (a worktree sharing public/assets and public/fonts)
  --local-spines    rewrite ${LOCAL_ENEMY_SPINES_FILE} and ${LOCAL_TOKEN_SPINES_FILE} from the
                    enemy and token models extracted by tools/local-extract/extract.py
                    (public/assets/local/spine/enemy/, public/assets/local/spine/token/)
  --client          [CUSTOM] no downloads: extract every file from the Arknights install on this computer
                    (the frozen plan tools/assets/client-plan.json, tools/local-extract/base.py), then build
                    data/assets.json; --game=<install or AB root> when it is not found, --python=<interpreter>
                    (default: the extractor's .venv-extract)
  --mirror-art      [CUSTOM] developers only: download the art from the community mirrors (the setup never does:
                    a run without --client, --offline or --dry-run stops unless this is given)
  --help            this text
Environment: SP_ASSET_SOURCE sets the default source; SP_GITHUB_PROXY sets the
HTTPS mirror prefix (default https://gh-proxy.com/; empty disables the proxy);
SP_ASSETS_STRICT=1 is the same as --strict (CI / packaging builds).
Mirror attempts have an 8 s response header timeout; response body has a separate idle timeout. Stops for this run after 3 consecutive
failures. Only explicitly enabled GitHub downloads use the third-party proxy.`;

/**
 * True for the usual truthy spellings of a boolean environment variable (`1`, `true`, `yes`, `on`); empty, `0`,
 * `false`, `no` and `off` are false, and so is anything absent.
 * @param {string|undefined} value
 * @returns {boolean}
 */
function envFlag(value) {
  return typeof value === 'string' && value !== '' && !/^(0|false|no|off)$/i.test(value);
}

/**
 * Parse CLI flags.
 * @param {string[]} argv
 * @returns {{concurrency:number, force:boolean, offline:boolean, dryRun:boolean, refreshIndex:boolean, prune:boolean, allowShrink:boolean, strict:boolean, addOnly:boolean, localSpines:boolean, voiceLang:string, voiceAll:boolean, optionalVoice:boolean, help:boolean, source:string, sourceSnapshot:string}}
 */
export function parseArgs(argv) {
  const o = { concurrency: 16, force: false, offline: false, dryRun: false, refreshIndex: false, prune: false, allowShrink: false, strict: envFlag(process.env.SP_ASSETS_STRICT), addOnly: false, localSpines: false, voiceLang: 'cn', voiceAll: false, optionalVoice: true, help: false, source: process.env.SP_ASSET_SOURCE || 'direct', sourceSnapshot: '' };
  for (const a of argv) {
    const [k, v] = a.split('=');
    if (k === '--concurrency') o.concurrency = Math.max(1, Math.min(64, parseInt(v, 10) || 16));
    else if (k === '--asset-source') o.source = v;
    else if (k === '--source-snapshot') { if (!v) throw new Error('--source-snapshot requires a path'); o.sourceSnapshot = a.slice(k.length + 1); }
    else if (k === '--force') o.force = true;
    else if (k === '--offline') o.offline = true;
    else if (k === '--dry-run') o.dryRun = true;
    else if (k === '--refresh-index') o.refreshIndex = true;
    else if (k === '--prune') o.prune = true;
    else if (k === '--allow-shrink') o.allowShrink = true;
    else if (k === '--strict') o.strict = true;
    else if (k === '--add-only') o.addOnly = true;
    else if (k === '--local-spines') o.localSpines = true;
    else if (k === '--voice-lang') { if (!VOICE_DIRS[v]) throw new Error(`unknown --voice-lang ${v} (cn | jp | en | kr)`); o.voiceLang = v; }
    else if (k === '--voice-all') o.voiceAll = true;
    else if (k === '--no-optional-voice') o.optionalVoice = false;
    // [CUSTOM 2026-12-11] everything from the player's own Arknights install (tools/assets/client-plan.mjs, base.py)
    else if (k === '--client') o.client = true;
    else if (k === '--mirror-art') o.mirrorArt = true;
    else if (k === '--game') o.game = a.slice(k.length + 1);
    else if (k === '--python') o.python = a.slice(k.length + 1);
    else if (k === '--help' || k === '-h') o.help = true;
    else throw new Error(`unknown option ${a}\n${HELP}`);
  }
  // no downloads: the files come from the install, and the manifest lists exactly what this install holds
  if (o.client) { o.offline = true; o.allowShrink = true; }
  if (o.addOnly && (o.prune || o.force)) throw new Error(`--add-only never deletes or rewrites files: not with --prune / --force\n${HELP}`);
  if (o.sourceSnapshot && (o.offline || o.addOnly || o.localSpines)) throw new Error('--source-snapshot is incompatible with --offline / --add-only / --local-spines');
  if (!o.help) validateSource(o.source);
  return o;
}

export function resolveProxyPrefix(source, offline = false, value = process.env.SP_GITHUB_PROXY) {
  return offline || source !== 'mirror' ? '' : normalizeProxyPrefix(value);
}

/**
 * What data/backups.json and data/chess.json add to the asset plan: `extraOperators` — every unit of backups.json
 * (`{ name, subProfessionId, nationId, skills: [{ index, skillId, iconId }] }`; buildPlan plans those research 07 lacks,
 * the 自选 owned-6★ picks), `tokenIds` — the summons of the 自选 picks (backups.json `tokens`), `moduleTypes` — the type
 * icon of every module a chess or a unit form offers.
 * @param {any} backups data/backups.json (or null)
 * @param {any} chess data/chess.json (or null)
 */
export function dataExtras(backups, chess) {
  const extraOperators = {};
  const moduleTypes = new Set();
  for (const [id, u] of Object.entries(backups?.units || {})) {
    const skills = new Map();
    for (const f of Object.values(u.forms || {})) {
      for (const sk of f.skills || []) if (!skills.has(sk.index)) skills.set(sk.index, { index: sk.index, skillId: sk.skillId, iconId: sk.iconId || sk.skillId });
      for (const m of f.modules || []) if (m.typeIcon) moduleTypes.add(m.typeIcon);
    }
    extraOperators[id] = { name: u.name, subProfessionId: u.subProfessionId, nationId: u.nationId, skills: [...skills.values()].sort((a, b) => a.index - b.index) };
  }
  for (const c of Object.values(chess || {})) for (const m of c?.modules || []) if (m.typeIcon) moduleTypes.add(m.typeIcon);
  return { extraOperators, tokenIds: Object.keys(backups?.tokens || {}).sort(), moduleTypes: [...moduleTypes].sort() };
}

/**
 * The shrink guard of data/assets.json (header): the entries of the current manifest `prev` that `next` would drop,
 * and whether `next` may be written — always when nothing is dropped (or there is no current manifest), otherwise
 * only with --allow-shrink or --prune.
 * @param {object|null} prev
 * @param {object} next
 * @param {{allowShrink?:boolean, prune?:boolean}} opts
 * @returns {{dropped:string[], write:boolean}}
 */
export function shrinkGuard(prev, next, { allowShrink = false, prune = false } = {}) {
  const dropped = prev ? droppedEntries(prev, next) : [];
  return { dropped, write: dropped.length === 0 || !!allowShrink || !!prune };
}

/**
 * The one summary line for the leaves the plan had resolved but whose every alternative file is missing on disk
 * (resolveTemplate `droppedLeaves`). Each of them disappears from data/assets.json, so the client has no entry at all —
 * for a sound, silence that no "the client uses fallbacks" wording explains. Printed on every run, empty or not: a
 * green line is the check that nothing was dropped.
 * @param {string[]} droppedLeaves dotted template paths
 * @param {number} [max] how many paths the line names before "…"
 * @returns {string}
 */
export function leafDropSummary(droppedLeaves, max = 8) {
  const n = droppedLeaves.length;
  if (!n) return '[assets] no leaf dropped: every planned leaf has a file on disk';
  return `[assets] ${n} ${n === 1 ? 'leaf' : 'leaves'} dropped: no alternative on disk ` +
    `(${droppedLeaves.slice(0, max).join(', ')}${n > max ? ', …' : ''})`;
}

/**
 * The error line of a --strict / SP_ASSETS_STRICT run that dropped at least one leaf for having no alternative on
 * disk. CI and packaging runs pass --strict so a manifest with such holes cannot ship (the entry is gone from the
 * client's manifest; nothing retries it later, the next plain run only warns again).
 * @param {string[]} droppedLeaves dotted template paths
 * @param {number} [max] how many paths the line names before pointing at the report
 * @returns {string}
 */
export function strictLeafDropError(droppedLeaves, max = 10) {
  const n = droppedLeaves.length;
  return `ERROR: ${n} ${n === 1 ? 'leaf' : 'leaves'} dropped for having no alternative on disk ` +
    `(--strict / SP_ASSETS_STRICT=1): ${droppedLeaves.slice(0, max).join(', ')}` +
    `${n > max ? `, … (all ${n} in ${relative(ROOT, REPORT)})` : ''}`;
}

/**
 * Exit code of a finished run: 0 only when nothing failed — every required asset is present, no leaf was dropped
 * while --strict / SP_ASSETS_STRICT is on, and the manifest was written (the shrink guard keeps the current one when
 * the rebuild would lose entries).
 * @param {{requiredMisses?:number, droppedLeaves?:number, strict?:boolean, manifestWritten?:boolean}} o
 * @returns {number} 0 or 1
 */
export function runExitCode({ requiredMisses = 0, droppedLeaves = 0, strict = false, manifestWritten = true } = {}) {
  if (requiredMisses) return 1;
  if (strict && droppedLeaves) return 1;
  return manifestWritten ? 0 : 1;
}

/**
 * Files under public/assets the manifest does not reference (`--prune` deletes them). public/assets/local/** belongs to
 * tools/local-extract (data/local-assets.json) and is never an orphan: --prune used to delete all of it. Compared without
 * case: on Windows / macOS a listed path and a file whose name differs only in case are one file (module/WAH-Y.png on
 * disk serves the listed module/wah-y.png), which --prune must not delete.
 * @param {string[]} onDisk forward-slash paths relative to public/assets
 * @param {Iterable<string>} referenced the manifest's files, same form
 */
export function orphanFiles(onDisk, referenced) {
  const listed = new Set([...referenced].map((r) => r.toLowerCase()));
  return onDisk.filter((r) => !listed.has(r.toLowerCase()) && !r.startsWith('local/'));
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const log = (m) => console.log(m);

async function readJson(rel) {
  const p = join(ROOT, rel);
  try { return JSON.parse(await readFile(p, 'utf8')); } catch (e) { throw new Error(`cannot read ${rel}: ${e.message}`); }
}

async function writeJsonAtomic(path, value, indent) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path + '.tmp', JSON.stringify(value, null, indent) + '\n');
  await rename(path + '.tmp', path);
}

/** All files under a directory, as forward-slash paths relative to it. */
async function listFiles(dir, base = dir, out = []) {
  let entries = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await listFiles(p, base, out);
    else if (e.isFile()) out.push(relative(base, p).split(sep).join('/'));
  }
  return out;
}

/** Remove fields that only make sense next to a resolved spine. */
function tidyManifest(m) {
  for (const e of Object.values(m.enemies || {})) if (!e.spine) delete e.spineAliasOf;
  for (const t of Object.values(m.tokens || {})) if (!t.spine) delete t.spineVariant;
  if (m.skillsById) {
    for (const [sid, iconId] of Object.entries(m.skillsById)) if (!m.skills?.[iconId]) delete m.skillsById[sid];
  }
  for (const c of Object.values(m.chars || {})) if (c.spine && !Object.keys(c.spine).length) delete c.spine;
}

/**
 * The extra dub trees (plan.mjs VOICE_OPTIONAL_TREES), resolved against the disk: a tree with no line on disk is
 * dropped, and `audio.voiceNativeLangType` keeps only the operators whose own-language dub landed.
 * @param {any} m resolved manifest body (mutated)
 */
export function tidyVoiceTrees(m) {
  const a = m?.audio;
  if (!a || typeof a !== 'object') return;
  for (const key of Object.keys(VOICE_OPTIONAL_TREES)) if (a[key] && !Object.keys(a[key]).length) delete a[key];
  if (a.voiceNativeLangType) {
    for (const id of Object.keys(a.voiceNativeLangType)) if (!a.voiceNative?.[id]) delete a.voiceNativeLangType[id];
    if (!Object.keys(a.voiceNativeLangType).length) delete a.voiceNativeLangType;
  }
}

function countStats(m, bytes, files) {
  const vals = (o) => Object.values(o || {});
  const spines = new Set();
  for (const c of vals(m.chars)) for (const s of vals(c.spine)) spines.add(s.skel);
  for (const e of vals(m.enemies)) if (e.spine) spines.add(e.spine.skel);
  for (const t of vals(m.tokens)) if (t.spine) spines.add(t.spine.skel);
  return {
    files,
    bytes,
    chars: Object.keys(m.chars || {}).length,
    charsWithBack: vals(m.chars).filter((c) => c.spine?.back).length,
    enemies: Object.keys(m.enemies || {}).length,
    enemiesWithSpine: vals(m.enemies).filter((e) => e.spine).length,
    tokens: Object.keys(m.tokens || {}).length,
    tokensWithSpine: vals(m.tokens).filter((t) => t.spine).length,
    spineModels: spines.size,
    bonds: Object.keys(m.bonds || {}).length,
    items: Object.keys(m.items || {}).length,
    bands: Object.keys(m.bands || {}).length,
    skills: Object.keys(m.skills || {}).length,
    modules: Object.keys(m.modules || {}).length,
    ui: Object.keys(m.ui || {}).length,
    sfxUnits: Object.keys(m.audio?.sfx?.units || {}).length,
    voiceChars: Object.keys(m.audio?.voice || {}).length,
    voiceJpChars: Object.keys(m.audio?.voiceJp || {}).length,
    voiceEnChars: Object.keys(m.audio?.voiceEn || {}).length,
    voiceKrChars: Object.keys(m.audio?.voiceKr || {}).length,
    voiceNativeChars: Object.keys(m.audio?.voiceNative || {}).length,
  };
}

/** Required assets whose absence makes the run fail (exit code 1). */
function requiredMisses(m, charIds) {
  const out = [];
  for (const id of charIds) {
    const c = m.chars?.[id];
    if (!c?.avatar) out.push(`${id}.avatar`);
    if (!c?.portrait) out.push(`${id}.portrait`);
    if (!c?.spine?.front) out.push(`${id}.spine.front`);
  }
  return out;
}

/**
 * Metadata of the local-client models of one kind (LOCAL_SPINE_KINDS: the committed file). With --local-spines it is
 * rewritten from the models extracted under public/assets/local/spine/<kind>/ (read only); otherwise extracted models
 * whose metadata differs from the committed one only get a warning — the manifest never depends on what this machine
 * extracted.
 * @param {{ localSpines: boolean, dryRun: boolean }} opts
 * @param {'enemy'|'token'} kind
 */
async function syncLocalSpines(opts, kind) {
  const k = LOCAL_SPINE_KINDS[kind];
  const committed = await loadLocalSpines(join(ROOT, k.file));
  const found = await k.find(ASSETS);
  if (!Object.keys(found).length) {
    if (opts.localSpines) log(`[local-spines] no extracted ${k.what} model under public/assets/${k.dir} — ${k.file} kept`);
    return committed;
  }
  const { meta, problems } = await localSpineMeta(ASSETS, found);
  for (const p of problems) log(`[local-spines] ${p}`);
  if (opts.localSpines && !opts.dryRun) {
    const models = { ...committed, ...meta };
    const sorted = Object.fromEntries(Object.keys(models).sort().map((id) => [id, models[id]]));
    await writeJsonAtomic(join(ROOT, k.file), { about: k.about, models: sorted }, 2);
    log(`[local-spines] ${Object.keys(meta).length} ${k.what} model(s) → ${k.file}`);
    return sorted;
  }
  for (const [id, m] of Object.entries(meta)) {
    if (JSON.stringify(m) !== JSON.stringify(committed[id])) log(`[local-spines] ${id}: the extracted model differs from ${k.file} (re-run with --local-spines to update it)`);
  }
  return committed;
}

/**
 * [CUSTOM 2026-12-11] The asset plan (what files the game needs and where each comes from), shared by the download
 * run and by --freeze-plan (tools/assets/client-plan.json: the frozen plan the install-only setup extracts against).
 */
export async function makePlan(opts, network) {
  const [assets07, ops03, enemies05, maps05] = await Promise.all([
    readJson('docs/research/07-assets.json'),
    readJson('docs/research/03-operators.json'),
    readJson('docs/research/05-enemies.json'),
    readJson('docs/research/05-maps.json'),
  ]);
  const { audioData, modelsData, charword } = await loadIndexes(ROOT, { refresh: opts.refreshIndex && !opts.offline, offline: opts.offline, log, ...network });
  const audio = indexAudio(audioData);
  // Skill attack slots follow each operator's mode list when the local fx index is on disk (#679). It is a client
  // extract (public/assets is not in git); without it the plan keeps the filename-letter fallback.
  const fxIndexPath = join(ROOT, 'public', 'assets', 'local', 'fx', 'index.json');
  let charModes = null;
  if (existsSync(fxIndexPath)) {
    const fxIndex = JSON.parse(await readFile(fxIndexPath, 'utf8'));
    charModes = charModesFromIndex(fxIndex);
    log(`[fx] skill modes for ${charModes.size} operators`);
  } else {
    log('[fx] no local fx index — skill attack slots stay on the filename letter');
  }
  // The game data built by tools/build-data.mjs (when present) may reference more
  // spawnable enemies/tokens than research lists (e.g. 机变 enemy swaps): cover them too.
  const versionSets = versionAssetData(ROOT);
  const all = presentationUnion(versionSets);
  log(`[versions] planning presentation for ${versionSets.length} official versions`);
  const extraHandbook = {};
  for (const d of versionSets) for (const b of Object.values(d.bosses || {})) {
    if (b?.enemyKey && typeof b.handbookId === 'string') extraHandbook[b.enemyKey] ??= b.handbookId;
  }
  const localEnemySpines = await syncLocalSpines(opts, 'enemy');
  const localTokenSpines = await syncLocalSpines(opts, 'token');
  const statsTemplate = await statsTemplateJobs(ROOT, { offline: opts.offline || opts.dryRun, log });
  const plan = buildPlan({
    assets07, ops03, enemies05, maps05, audio, modelsData, charword, voiceLang: opts.voiceLang,
    // default: only the slots a battle can play (plan.mjs VOICE_BATTLE_SLOTS); --voice-all takes the whole official set
    voiceSlots: opts.voiceAll ? null : undefined,
    optionalVoice: opts.optionalVoice,
    extraEnemyIds: Object.keys(all.enemies),
    extraTokenIds: Object.keys(all.tokens),
    extraHandbook,
    localEnemySpines,
    localTokenSpines,
    extraOperators: all.operators,
    extraBands: all.bands,
    extraItems: all.items,
    extraBonds: all.bonds,
    moduleTypes: all.moduleTypes,
    statsTemplate,
    charModes,
  });
  return plan;
}

/**
 * [CUSTOM 2026-12-11] --client: the frozen plan (tools/assets/client-plan.json), every file of it extracted from the
 * Arknights install on this computer by tools/local-extract/extract.py --base-jobs (base.py), each Spine model's pages
 * read back from the atlas it wrote. The rest of the run (fonts, Spine post-processing, the manifest) is the usual
 * offline one.
 */
async function clientPlan(opts) {
  const { loadClientPlan } = await import('./assets/client-plan.mjs');
  const { frozen, plan } = loadClientPlan();
  await mkdir(CACHE, { recursive: true });
  const jobsFile = join(CACHE, 'client-jobs.json');
  await writeJsonAtomic(jobsFile, {
    assetsRoot: ASSETS, fontsRoot: FONTS, indexCache: join(CACHE, 'client-containers.json'),
    files: frozen.files, models: frozen.models, fonts: frozen.fonts,
  });
  const python = opts.python || (process.platform === 'win32'
    ? join(ROOT, '.venv-extract', 'Scripts', 'python.exe') : join(ROOT, '.venv-extract', 'bin', 'python'));
  if (!existsSync(python)) throw new Error(`--client needs the extractor's Python (${python}): run node tools/setup.mjs first`);
  const args = ['-I', '-B', join(ROOT, 'tools', 'local-extract', 'extract.py'), '--base-jobs', jobsFile, ...(opts.game ? ['--game', opts.game] : [])];
  log(`[client] extracting ${frozen.files.length} files, ${frozen.models.length} Spine models and ${frozen.fonts.length} fonts from the Arknights install`);
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(python, args, { stdio: 'inherit', env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } });
  if (r.status !== 0) throw new Error(`the extractor stopped (exit ${r.status ?? r.signal}): no Arknights install found, or it could not be read`);
  // [CUSTOM 2026-12-13] (owner: "All effects sounds everything matches all the work we previously did") the two sound
  // tables — which sounds each operator's and enemy's attack, skill and projectile play (tools/assets/unitsfx.py) and
  // every sound's own settings (tools/assets/sfxbanks.py) — were made by hand on one computer and went with the art.
  // They are names and numbers: tools/assets/tables has them, and the sounds they name are on the plan's file list.
  for (const t of ['_banks.json', '_unitsfx.json']) {
    const src = join(ROOT, 'tools', 'assets', 'tables', t);
    if (existsSync(src)) {
      await mkdir(join(ASSETS, 'audio'), { recursive: true });
      await writeFile(join(ASSETS, 'audio', t), await readFile(src));
    }
  }
  // each model's pages: the page lines of the atlas the extractor wrote
  for (const m of plan.models.values()) {
    const atlas = join(ASSETS, m.atlas.rel);
    if (!existsSync(atlas)) continue;
    const text = await readFile(atlas, 'utf8');
    const pages = text.split(/\r?\n/).filter((line, i, all) => /\.png$/i.test(line.trim()) && (i === 0 || !all[i - 1].trim()));
    m.pngs = pages.map((p) => ({ rel: m.dir + p.trim(), urls: [], kind: 'png' }));
  }
  try {
    const res = JSON.parse(await readFile(`${jobsFile}.result.json`, 'utf8'));
    log(`[client] ${res.written} files written (${res.skipped} already there), ${Object.keys(res.models).length} models, ` +
      `${res.fonts.length} fonts; ${res.problems.length} not in this install (see ${relative(ROOT, jobsFile)}.result.json)`);
  } catch { /* the summary below still lists what the manifest lacks */ }
  // [CUSTOM 2026-12-14] the 联防 plate's sprites, by its prefab's own references (tools/ui/official-plates.py)
  const help = join(ASSETS, 'ui', 'helpBattleDialog');
  const hr = spawnSync(python, ['-I', '-B', join(ROOT, 'tools', 'ui', 'official-plates.py'), '--game', opts.game || 'auto', '--help-dialog', help],
    { stdio: 'inherit', env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } });
  if (hr.status !== 0) log('[client] the joint-defence plate\'s sprites were not extracted');
  for (const f of existsSync(help) ? await readdir(help) : []) {
    if (f.endsWith('.png')) plan.template.ui[`helpBattleDialog/${f.slice(0, -4)}`] = { alts: [{ rel: `ui/helpBattleDialog/${f}`, urls: [], kind: 'png' }] };
  }
  await statisticsArt(plan);
  await standInFiles();
  return plan;
}

/**
 * [CUSTOM 2026-12-14] (owner: "for the sounds that the pc install cannot find, keep the sound effect in the .zip. write a
 * comment or something that its an exception, and will be in the project until the real sound is found") An exception
 * to "everything comes from the install": the few files the English client does not have (tools/assets/stand-in,
 * its README lists them) are copied to the same path under public/assets when the extraction did not write them.
 */
async function standInFiles() {
  const root = join(ROOT, 'tools', 'assets', 'stand-in');
  const files = [];
  const visit = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.isDirectory()) await visit(join(dir, e.name));
      else if (e.name !== 'README.md') files.push(join(dir, e.name));
    }
  };
  await visit(root);
  let n = 0;
  for (const src of files) {
    const dst = join(ASSETS, relative(root, src));
    if (existsSync(dst)) continue;
    await mkdir(dirname(dst), { recursive: true });
    await writeFile(dst, await readFile(src));
    n += 1;
  }
  if (n) log(`[client] ${n} stand-in file(s) the English client lacks, from tools/assets/stand-in`);
}

/**
 * [CUSTOM 2026-12-13] (owner, asked whether setup may download the statistics screen's art from the official Arknights
 * website: "Yeah It may") The one set of files that is not in the game install: the official statistics page's frames,
 * badges and two fonts (tools/assets/stats-template.mjs — the page's own stylesheet and its CDN, web.hycdn.cn). They
 * are fetched once into public/assets/ui/statistics and listed in the manifest; with no network the screen keeps its
 * plain look and the next extraction tries again.
 */
async function statisticsArt(plan, { fetchImpl = globalThis.fetch } = {}) {
  let got = 0, jobs = [];
  try {
    jobs = await statsTemplateJobs(ROOT, { log, fetchImpl });
  } catch (e) {
    log(`[stats-assets] ${e.message}`);
  }
  await Promise.all(jobs.map(async ({ name, ...job }) => {
    const dst = join(ASSETS, job.rel);
    try {
      if (!existsSync(dst)) {
        const url = job.urls[0];
        if (!url) return;
        let bytes;
        if (url.startsWith('data:')) {
          const comma = url.indexOf(',');
          bytes = /;base64$/i.test(url.slice(0, comma)) ? Buffer.from(url.slice(comma + 1), 'base64') : Buffer.from(decodeURIComponent(url.slice(comma + 1)), 'utf8');
        } else {
          const r = await fetchImpl(url, { signal: AbortSignal.timeout(30000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          bytes = Buffer.from(await r.arrayBuffer());
        }
        await mkdir(dirname(dst), { recursive: true });
        await writeFile(`${dst}.part`, bytes);
        await rename(`${dst}.part`, dst);
      }
      plan.template.ui[`statistics/${name}`] = { alts: [{ ...job, urls: [] }] };
      got++;
    } catch (e) {
      log(`[stats-assets] ${job.rel}: ${e.message}`);
    }
  }));
  if (jobs.length) log(`[stats-assets] ${got} of ${jobs.length} statistics screen files (official website)`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { log(HELP); return 0; }
  const t0 = Date.now();
  log(`[assets] root ${ROOT}`);
  if (!skelParserAvailable()) throw new Error('@pixi-spine/runtime-3.8 not found — run `npm install` first');

  const proxyPrefix = resolveProxyPrefix(opts.source, opts.offline);
  const verifier = opts.sourceSnapshot ? new SourceVerifier(JSON.parse(await readFile(opts.sourceSnapshot, 'utf8'))) : undefined;
  const source = await selectDownloadSource({ mode: opts.source, offline: opts.offline, proxyPrefix, log, verified: !!verifier });
  const mirrorPolicy = new MirrorPolicy({ source, proxyPrefix, log });
  const network = { source, proxyPrefix, mirrorPolicy, verifier };
  // [CUSTOM 2026-12-11] (owner: "Remove the voices and the art that doesn't come from the install") the mirrors' art is
  // never downloaded by default: the setup extracts from the player's Arknights install (--client)
  if (!opts.client && !opts.offline && !opts.dryRun && !opts.mirrorArt) {
    throw new Error('The art, models and sounds come from the Arknights install on this computer: run node tools/setup.mjs '
      + '(or node tools/fetch-assets.mjs --client). Developers: --mirror-art downloads the community mirrors\' copies.');
  }
  const plan = opts.client ? await clientPlan(opts) : await makePlan(opts, network);
  const leaves = collectLeaves(plan.template);
  log(`[plan] ${leaves.length} files + ${plan.models.size} Spine models ` +
    `(${Object.keys(plan.template.chars).length} chars, ${Object.keys(plan.template.enemies).length} enemies, ` +
    `${Object.keys(plan.template.tokens).length} tokens, ${Object.keys(plan.template.ui).length} UI sprites, ` +
    `${Object.keys(plan.template.audio.sfx.units).length} units with SFX, ` +
    `${Object.keys(plan.template.audio.voice).length} operators with ${opts.voiceLang.toUpperCase()} voice, ` +
    `${Object.keys(plan.template.audio.voiceJp || {}).length} with JP voice, ` +
    `${Object.keys(plan.template.audio.voiceEn || {}).length} with EN, ` +
    `${Object.keys(plan.template.audio.voiceKr || {}).length} with KR, ` +
    `${Object.keys(plan.template.audio.voiceNative || {}).length} with an own-language dub)`);
  if (opts.dryRun) {
    for (const n of plan.notes) log(`  note: ${n}`);
    return 0;
  }

  const dl = new Downloader({
    root: ASSETS, ledgerPath: join(CACHE, 'assets-ledger.json'),
    concurrency: opts.concurrency, force: opts.force, keepExisting: opts.addOnly, log, ...network,
  });
  await dl.loadLedger();
  const downloadErrors = opts.offline ? [] : await downloadLeaves(leaves, dl, ASSETS, 'files');

  let current = null;
  if (existsSync(MANIFEST)) {
    try { current = JSON.parse(await readFile(MANIFEST, 'utf8')); } catch (e) { log(`[manifest] the current ${relative(ROOT, MANIFEST)} is unreadable (${e.message}): replaced`); }
  }

  // Fonts (--add-only: not rebuilt — public/fonts may be another checkout's; the manifest keeps its current entry)
  let fontErrors = [];
  let acceptedFonts;
  if (!opts.offline && !opts.addOnly) {
    const fdl = new Downloader({ root: FONTS, ledgerPath: join(CACHE, 'fonts-ledger.json'), concurrency: 4, force: opts.force, log, ...network });
    await fdl.loadLedger();
    await fdl.run(fontJobs(), 'fonts');
    acceptedFonts = fdl.accepted;
    dl.totals.bytesDownloaded += fdl.totals.bytesDownloaded;
    for (const k of ['ok', 'skip', 'miss', 'error']) dl.totals[k] += fdl.totals[k];
  }
  const fonts = opts.addOnly ? { files: {}, errors: [] } : await buildFonts(FONTS, log, {
    verified: !!verifier,
    ...(verifier ? { available: (rel) => acceptedFonts.has(rel) } : null),
  });
  fontErrors = fonts.errors;

  // Spine
  const spine = await processModels(plan.models, {
    root: ASSETS, dl, cachePath: join(CACHE, 'spine-info.json'), download: !opts.offline, log,
    ...(opts.addOnly ? { writable: (rel) => dl.written.has(rel) } : null),
  });

  // Manifest
  const resolved = resolveTemplate(plan.template, {
    root: ASSETS, spine: spine.entries, sourceOf: (rel) => dl.ledger.files[rel]?.url,
    ...(verifier ? { available: (rel) => dl.accepted.has(rel) } : null),
  });
  let body = resolved.value;
  tidyManifest(body);
  tidyVoiceTrees(body);
  const fontFaces = {};
  for (const [name, f] of Object.entries(fonts.files)) fontFaces[name] = f;
  body.fonts = opts.addOnly && current?.fonts ? current.fonts
    : (verifier ? fonts.css : existsSync(join(FONTS, 'fonts.css'))) ? { css: '/fonts/fonts.css', faces: fontFaces } : { faces: fontFaces };
  if (opts.addOnly && current) {
    const { version, hash, generator, stats, ...previous } = current;
    body = addManifestEntries(previous, body);
    // Retained entries still participate in size accounting and orphan detection.
    const files = (v) => {
      if (typeof v === 'string' && v.startsWith('/assets/')) resolved.files.add(v.slice('/assets/'.length));
      else if (v && typeof v === 'object') for (const x of Object.values(v)) files(x);
    };
    files(body);
  }
  // [CUSTOM 2026-12-23] (owner: "executer s1 is using s2 animation? when did this change to wrong") the skills' clips
  // corrected from the game's own mapping (tools/assets/skillclips.mjs) — a rebuild from the name rules alone dropped them
  // (setup's --client run of 2026-12-19: 送葬人 S1 on his S2 clips, 36 more models); with no effect bindings yet (a first
  // setup) tools/setup.mjs corrects the file once the effects are built
  {
    const bind = join(ROOT, 'public', 'assets', 'ofx', '_bindings.json'), ch = join(ROOT, 'data', 'chess.json');
    if (existsSync(bind) && existsSync(ch)) {
      try {
        const { fixSkillClips } = await import('./assets/skillclips.mjs');
        const n = fixSkillClips(body, JSON.parse(await readFile(ch, 'utf8')), JSON.parse(await readFile(bind, 'utf8'))).length;
        if (n) log(`[manifest] ${n} skill clips corrected from the game's mapping (tools/assets/skillclips.mjs)`);
      } catch (e) { log(`[manifest] skill clip corrections skipped: ${e.message}`); }
    }
  }
  const bytes = totalBytes(ASSETS, resolved.files);
  const manifest = {
    version: MANIFEST_VERSION,
    hash: contentHash(body),
    generator: 'tools/fetch-assets.mjs',
    stats: countStats(body, bytes, resolved.files.size),
    ...body,
  };
  const guard = shrinkGuard(current, manifest, opts);
  if (guard.write) await writeJsonAtomic(MANIFEST, manifest);

  // Orphans: files on disk that the manifest does not reference (e.g. after a mapping change).
  const orphans = orphanFiles(await listFiles(ASSETS), new Set([...resolved.files, ...dl.preserved]));
  if (opts.prune) for (const r of orphans) { try { await unlink(join(ASSETS, r)); } catch { /* ignore */ } }

  const charIds = Object.keys(plan.template.chars);
  const required = requiredMisses(manifest, charIds);
  // Leaves the plan had resolved and the manifest loses here (no alternative of theirs on disk): reported on their own
  // line below and kept in the report, whether or not they shrink the committed manifest.
  const droppedLeaves = resolved.droppedLeaves;
  const report = {
    downloadedBytes: dl.totals.bytesDownloaded,
    totals: dl.totals,
    stats: manifest.stats,
    requiredMisses: required,
    droppedLeaves,
    misses: resolved.misses,
    downloadErrors, // leaves whose primary failed transiently (fallbacks not tried; re-run to retry)
    fallbacks: resolved.fallbacks,
    spineProblems: spine.problems,
    fontErrors,
    orphans: opts.prune ? [] : orphans,
    pruned: opts.prune ? orphans : [],
    manifestWritten: guard.write,
    droppedEntries: guard.dropped, // entries of the previous data/assets.json the rebuilt one lacks
    notes: plan.notes,
  };
  await writeJsonAtomic(REPORT, report, 1);

  // Summary
  const s = manifest.stats;
  log('');
  log('=== fetch-assets summary ===');
  log(`downloaded this run : ${mb(dl.totals.bytesDownloaded)} (ok ${dl.totals.ok}, skipped ${dl.totals.skip}, missing ${dl.totals.miss}, errors ${dl.totals.error}` +
    `${dl.totals.sizeChanged ? `, ${dl.totals.sizeChanged} changed upstream` : ''})`);
  log(`on disk (manifest)  : ${mb(s.bytes)} in ${s.files} files`);
  log(`chars ${s.chars} (Back model ${s.charsWithBack}) · enemies ${s.enemies} (Spine ${s.enemiesWithSpine}) · tokens ${s.tokens} (Spine ${s.tokensWithSpine}) · Spine models ${s.spineModels}`);
  log(`bonds ${s.bonds} · items ${s.items} · bands ${s.bands} · skill icons ${s.skills} · UI ${s.ui} · units with SFX ${s.sfxUnits}`);
  const overlays = (o) => Object.values(o || {}).filter((e) => e?.spineLocal).length;
  log(`local-client models (spineLocal, drawn when extracted): enemies ${overlays(manifest.enemies)} · tokens ${overlays(manifest.tokens)}`);
  log(`operator battle voice: ${s.voiceChars} charIds (--voice-lang=${opts.voiceLang}) · JP dub (audio.voiceJp): ${s.voiceJpChars} charIds · EN ${s.voiceEnChars} · KR ${s.voiceKrChars} · own-language dub ${s.voiceNativeChars}`);
  log(`fonts: ${Object.values(fonts.files).map((f) => f.woff2 || f.original).join(', ') || 'none'}`);
  if (resolved.fallbacks.length) { log(`fallbacks used (${resolved.fallbacks.length}):`); for (const f of resolved.fallbacks.slice(0, 20)) log(`  ${f}`); }
  if (downloadErrors.length) log(`download errors (${downloadErrors.length}, re-run to retry): ${downloadErrors.slice(0, 10).join(', ')}`);
  log(leafDropSummary(droppedLeaves));
  if (resolved.misses.length) {
    log(`missing (${resolved.misses.length}, omitted from manifest; the client falls back only where the entry has another alternative):`);
    for (const m of resolved.misses.slice(0, 40)) log(`  ${m}`);
    if (resolved.misses.length > 40) log(`  … see ${REPORT}`);
  }
  if (spine.problems.length) { log(`spine notes (${spine.problems.length}):`); for (const p of spine.problems.slice(0, 20)) log(`  ${p}`); }
  for (const e of fontErrors) log(`font error: ${e}`);
  if (orphans.length) log(opts.prune ? `pruned ${orphans.length} unreferenced files` : `${orphans.length} unreferenced files on disk (run with --prune to delete)`);
  if (guard.dropped.length) {
    log(guard.write
      ? `data/assets.json lost ${guard.dropped.length} entries (${opts.prune ? '--prune' : '--allow-shrink'}):`
      : `ERROR: data/assets.json NOT written — it would lose ${guard.dropped.length} entries the current one has (their files are missing here):`);
    for (const k of guard.dropped) log(`  ${k}`);
    if (!guard.write) log('  re-run to retry the downloads (--refresh-index for the audio/model indexes), or pass --allow-shrink (or --prune) to write the smaller manifest');
  }
  log(`manifest: ${MANIFEST}${guard.write ? '' : ' (kept)'} · report: ${REPORT} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (required.length) log(`${opts.client ? 'not in this Arknights install' : 'ERROR'}: ${required.length} required assets missing: ${required.slice(0, 10).join(', ')}`);
  if (opts.strict && droppedLeaves.length) {
    log(strictLeafDropError(droppedLeaves));
    log('  a plain run downloads them again (--refresh-index if the upstream index lost them); without --strict / SP_ASSETS_STRICT this is only a warning');
  }
  if (verifier && (dl.totals.error || fontErrors.length || downloadErrors.length)) return 1;
  // [CUSTOM 2026-12-11] --client: what this install lacks (an operator Arknights Global has not released yet) is drawn
  // with the client's own stand-in, never a reason to stop
  return runExitCode({ requiredMisses: opts.client ? 0 : required.length, droppedLeaves: droppedLeaves.length, strict: opts.strict, manifestWritten: guard.write });
}

// run only as a script (tests import parseArgs / shrinkGuard)
const invoked = (() => { try { return pathToFileURL(realpathSync(process.argv[1] || '')).href; } catch { return null; } })();
if (invoked === import.meta.url && !restartForEnvProxy()) {
  main().then((code) => { process.exitCode = code; }, (e) => {
    console.error(`[assets] FAILED: ${process.env.DEBUG ? e?.stack || e : e?.message || e}`);
    process.exitCode = 1;
  });
}
