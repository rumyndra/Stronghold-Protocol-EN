// [CUSTOM 2026-12-11] (owner: "I want the person to download our release, extract it, open the folder, start server,
// everything extracts from their arknights install. Keep our release clean of arknights assets and only extract from
// official" · "Remove the voices and the art that doesn't come from the install" · "Look alikes that reuse other
// arknights art need to go")
//
// The frozen asset plan. `node tools/assets/client-plan.mjs` builds the asset plan (tools/fetch-assets.mjs makePlan:
// which files the game needs and under which names) once, on a development machine that can read the plan's indexes,
// and writes tools/assets/client-plan.json: the manifest template, the Spine models, and for every file the address of
// the asset inside the Arknights client (its AssetBundle container path, `dyn/…` without the extension). A player's
// setup never reads the indexes: `node tools/fetch-assets.mjs --client` loads the frozen plan and extracts every file
// from the player's own install (tools/local-extract/base.py), then builds data/assets.json the usual way.
//
// Only the first alternative of a file is kept: the others were stand-ins drawn with another unit's art (a base enemy's
// icon for its variant, a fallback language's voice line); a file the install does not hold is simply absent and the
// client draws its own stand-in. Files that exist only on a website (the official statistics page's art) are left out.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONTS } from './fonts.mjs';
import { isLiteral, literalValue, literal } from './manifest.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CLIENT_PLAN = join(HERE, 'client-plan.json');
export const CLIENT_PLAN_VERSION = 1;

// yuanyan3060/ArknightsGameResource names its folders after the client's sprite folders
const YUANYAN = {
  avatar: 'dyn/arts/charavatars/',
  portrait: 'dyn/arts/charportraits/',
  enemy: 'dyn/arts/enemies/',
  skill: 'dyn/arts/skills/',
};

// fonts.mjs FONTS name → the client's Font asset name (Arknights_Data/sharedassets*.assets)
export const CLIENT_FONTS = {
  'bender-regular': 'JovannyLemonad-Bender',
  'bender-light': 'JovannyLemonad-Bender-Light',
  'novecento-wide-normal': 'Novecentowide-Normal',
};

const stripExt = (p) => p.replace(/\.[a-z0-9]+$/i, '');

/**
 * The client address of a mirror URL: `{ key }` = the bundle container path without its extension (exact), or
 * `{ stem }` = an asset name to look up among the client's sprites when the mirror's folder is not a client folder.
 * null when the file is not in the client at all (a website's file).
 */
export function clientSource(url) {
  if (typeof url !== 'string' || !url) return null;
  let path;
  try { path = decodeURIComponent(new URL(url).pathname); } catch { return null; }
  // ArknightsAssets2: …/<branch>/assets/dyn/<the container path>.<converted extension>
  const aa2 = /\/ArknightsAssets2\/[^/]+\/assets\/(dyn\/.+)$/.exec(path);
  if (aa2) return { key: stripExt(aa2[1]).toLowerCase() };
  const yy = /\/ArknightsGameResource\/[^/]+\/([^/]+)\/(.+)$/.exec(path);
  if (yy) {
    const name = stripExt(yy[2]);
    return YUANYAN[yy[1]] ? { key: (YUANYAN[yy[1]] + name).toLowerCase() } : { stem: name.toLowerCase() };
  }
  return null;
}

const LITERAL_KEY = '$literal';

/** Freeze a plan (makePlan's result) into the JSON the client setup reads. */
export function freezePlan(plan) {
  const files = [];
  const dropped = { website: 0, alternatives: 0 };
  // The template's own node kinds (tools/assets/manifest.mjs): a literal (a symbol-keyed wrapper JSON cannot carry:
  // written as { $literal: value }), a leaf (its alternatives: only the first kept, as its client address), a model
  // reference ({ model }), plain arrays and objects.
  const walk = (node) => {
    if (node === null || typeof node !== 'object') return node;
    if (isLiteral(node)) return { [LITERAL_KEY]: literalValue(node) };
    if (Array.isArray(node.alts)) {
      const first = node.alts[0];
      dropped.alternatives += Math.max(0, node.alts.length - 1);
      const src = first ? clientSource([].concat(first.urls || first.url || [])[0]) : null;
      if (!first || !src) {
        if (first) dropped.website++;
        return { alts: [] };
      }
      files.push({ rel: first.rel, kind: first.kind, ...src });
      return { alts: [{ rel: first.rel, kind: first.kind, urls: [] }] };
    }
    if (Array.isArray(node)) return node.map(walk);
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
  };
  const template = walk(plan.template);
  // Every enemy and summon is drawn with its own battle model, read from the install (enemy art bundles, battle token
  // packs): the community dumps' gaps were filled with another unit's model (`spineAliasOf`: the plain 源石虫 for the
  // burning slugs; a summon's outfit variant, `spineVariant`), which the install never needs. `spineLocal` (the same
  // own model as an optional local overlay) is the base model now.
  const own = new Map();
  for (const [kind, table] of [['enemy', template.enemies], ['token', template.tokens]]) {
    for (const [id, e] of Object.entries(table || {})) {
      if (!e || typeof e !== 'object') continue;
      const key = `${kind}:${id}`;
      const dir = `spine/${kind}/${id}/`;
      own.set(key, { key, kind, dir, skillIndices: [0], id, face: null, skel: `${dir}${id}.skel`, atlas: `${dir}${id}.atlas` });
      e.spine = { model: key };
      delete e.spineAliasOf;
      delete e.spineVariant;
      delete e.spineLocal;
    }
  }
  const models = [...plan.models.values()].filter((m) => m.kind === 'op').map((m) => ({
    key: m.key, kind: m.kind, dir: m.dir, skillIndices: m.skillIndices,
    // the model's id (and face): op:<charId>:<front|back>, token:<tokenId>, enemy:<enemyId>
    id: m.key.split(':')[1], face: m.key.split(':')[2] || null,
    skel: m.skel.rel, atlas: m.atlas.rel,
  })).concat([...own.values()]);
  const fonts = FONTS.map((f) => ({ rel: `${f.name}.${f.ext}`, name: f.name, font: CLIENT_FONTS[f.name] || null }));
  return { version: CLIENT_PLAN_VERSION, template, models, files, fonts, dropped };
}

/** The frozen plan, in makePlan's shape (models as a Map), for fetch-assets --client. */
export function loadClientPlan(file = CLIENT_PLAN) {
  if (!existsSync(file)) throw new Error(`${file} is missing — the release ships it; a checkout builds it with node tools/assets/client-plan.mjs`);
  const frozen = JSON.parse(readFileSync(file, 'utf8'));
  if (frozen.version !== CLIENT_PLAN_VERSION) throw new Error(`${file}: version ${frozen.version}, expected ${CLIENT_PLAN_VERSION}`);
  const models = new Map(frozen.models.map((m) => [m.key, {
    key: m.key, kind: m.kind, dir: m.dir, pma: false, skillIndices: m.skillIndices, baseUrl: null,
    skel: { rel: m.skel, urls: [], kind: 'skel' },
    atlas: { rel: m.atlas, urls: [], kind: 'atlas', mutable: true },
    pngs: [], // filled from the extracted atlas (fetch-assets --client)
  }]));
  const revive = (node) => {
    if (node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(revive);
    if (Object.hasOwn(node, LITERAL_KEY) && Object.keys(node).length === 1) return literal(node[LITERAL_KEY]);
    if (Array.isArray(node.alts)) return node;
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, revive(v)]));
  };
  return { frozen, plan: { template: revive(frozen.template), models, notes: [] } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { makePlan, parseArgs } = await import('../fetch-assets.mjs');
  const plan = await makePlan(parseArgs(['--offline']), {});
  const frozen = freezePlan(plan);
  writeFileSync(CLIENT_PLAN, `${JSON.stringify(frozen)}\n`);
  const byKind = {};
  for (const f of frozen.files) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  console.log(`[client-plan] ${frozen.files.length} files ${JSON.stringify(byKind)}, ${frozen.models.length} Spine models, ` +
    `${frozen.fonts.length} fonts; left out: ${frozen.dropped.website} website files, ${frozen.dropped.alternatives} stand-in alternatives → ${CLIENT_PLAN}`);
}
