// [CUSTOM 2026-11-28] (owner: "update the extractor to include all relevant outfits to our project") the extractor's
// outfit list (tools/local-extract/skin_list.json, rebuilt by skin_list_build.py from the clients' skin tables) and the
// wiring of the outfit tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const LIST = JSON.parse(read('tools/local-extract/skin_list.json'));
const ASSETS = JSON.parse(read('data/assets.json'));

test('skin_list.json: every roster outfit once, with a URL-safe file stem', () => {
  const skins = LIST.skins;
  assert.equal(LIST.count, skins.length);
  assert.equal(new Set(skins.map((s) => s.id)).size, skins.length, 'ids are unique');
  assert.equal(new Set(skins.map((s) => s.stem)).size, skins.length, 'stems are unique');
  for (const s of skins) {
    assert.match(s.stem, /^[A-Za-z0-9_.-]+$/, `${s.id}: a '#' or '@' cannot be in an asset URL`);
    assert.equal(s.stem, s.id.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, ''));
    assert.match(s.char, /^char_[0-9]+_[a-z0-9]+$/);
    assert.ok(s.id.startsWith(s.char), s.id);
    assert.ok(ASSETS.chars[s.char], `${s.id}: its operator is on the roster`);
    if (s.own) {
      assert.equal(s.id, `${s.char}#2`);
      assert.ok(s.dyn, `${s.id}: an operator's own look is listed only for its animated illustration`);
    } else {
      assert.ok(s.id.includes('@'));
      for (const k of ['name', 'illust', 'avatar', 'portrait']) assert.ok(typeof s[k] === 'string' && s[k], `${s.id}: ${k}`);
      assert.ok(s.i18n?.en?.name, `${s.id}: its English name`);
      assert.ok(Number.isFinite(s.sort));
      for (const [tokenId, tokenSkin] of Object.entries(s.tokens || {})) {
        assert.match(tokenId, /^token_/);
        assert.ok(typeof tokenSkin === 'string' && tokenSkin);
      }
    }
    if (s.dyn) assert.match(s.dyn, /^dyn_illust_char_/);
  }
  const outfits = skins.filter((s) => !s.own);
  assert.ok(outfits.length >= 285, `${outfits.length} outfits`);
  assert.ok(new Set(outfits.map((s) => s.char)).size >= 186);
  assert.ok(skins.filter((s) => s.dyn).length >= 89, 'the animated illustrations');
  // the order of the file: by operator, its own look first, then the game's order
  for (let i = 1; i < skins.length; i++) {
    const a = skins[i - 1], b = skins[i];
    assert.ok(a.char < b.char || (a.char === b.char && (!!a.own >= !!b.own)), `${a.id} before ${b.id}`);
  }
});

test('the extractor runs the outfits with --only skins and keeps their files out of the manifest groups', () => {
  const extract = read('tools/local-extract/extract.py');
  assert.match(extract, /import skins\b/);
  assert.match(extract, /--only skins/);
  assert.match(extract, /'skins' in args\.only/);
  assert.match(extract, /skins\.export\(ab_root, out_root, manifest, print, ids=only_chars[,)]/);
  assert.match(extract, /operators\.merge_chars\(chars, skins\.finish\(/);
  const skins = read('tools/local-extract/skins.py');
  assert.match(skins, /SUBS = \(ART_SUB, AVATAR_SUB, PORTRAIT_SUB, SPINE_SUB, TOKEN_SUB, DYN_SUB\)/);
  assert.match(skins, /\n    manifest = \{\}\n/, 'export() records the files in a manifest of its own');
  // an illustration with an alpha of its own takes no mask; a mask is never the battle model's page mask
  assert.match(skins, /'\/battle\/' not in \(o\.container or ''\)/);
  assert.match(skins, /own_alpha = sum\(hist\[:128\]\) > 0\.03 \* 64 \* 64/);
});

test('the Python tools parse', { skip: spawnSync('python3', ['--version']).status !== 0 && 'no python3' }, () => {
  for (const f of ['tools/local-extract/skins.py', 'tools/local-extract/skin_list_build.py', 'tools/local-extract/extract.py', 'tools/local-extract/operators.py',
    'tools/ofx/export.py', 'tools/ofx/skins.py', 'tools/ofx/dynfx.py', 'tools/ofx/fxenv.py', 'tools/ofx/load.py', 'tools/ofx/shdump.py']) {
    assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
    const r = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', new URL(`../${f}`, import.meta.url).pathname], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test('the effect tools: outfit swaps become sk_<key> documents; an illustration\'s effects one document a prefab', () => {
  const sk = read('tools/ofx/skins.py');
  assert.match(sk, /docs\['sk_' \+ effect_key\(cid\)\]/);
  assert.match(sk, /return \{'angel': 'angle'\}\.get\(k, k\)/, 'the bundle key the client derives (render/ofx/battle.js KEY_ALIAS)');
  assert.match(read('public/js/render/ofx/battle.js'), /const KEY_ALIAS = \{ angel: 'angle' \}/);
  assert.match(read('public/js/render/ofx/battle.js'), /const sk = 'sk_' \+ \(ofxKey\(/);
  const ex = read('tools/ofx/export.py');
  assert.match(ex, /TREES = \(PLAN or \{\}\)\.get\('trees'\) or \{\}/);
  assert.match(ex, /for cpath, ref in env\.container\.items\(\):\n        base = cpath\.lower\(\)\.rsplit\('\/', 1\)\[-1\]/, 'the prefab the container names, not any root filed under its path');
  assert.match(ex, /if TREE_MODE and '\/3D\/' in info\['name'\]:/, 'only the lit 3D shaders are left out');
  assert.match(read('tools/ofx/dynfx.py'), /BRANCHES = \['General Effects', 'Idle Only Effects'\]/);
  assert.match(read('public/js/render/dynIllust.js'), /const FX_BASE = '\/assets\/local\/dyn\/fx\/'/);
  assert.match(read('public/js/render/ofx/player.js'), /mat\.sh === 'Torappu\/Particles-L2D\/Mask\/Erase'/);
});

test('the effect player draws the animated illustrations\' own shaders as the game compiled them (tools/ofx/shdump.py)', () => {
  const pl = read('public/js/render/ofx/player.js');
  // the fragment shader's three branches and their uniforms
  assert.match(pl, /uniform vec4 uK; uniform vec4 uKa; uniform vec4 uKb; uniform vec4 uKt;/);
  assert.match(pl, /off = 0\.1 \* \(n1 \* uKa\.zw \+ n2 \* uKb\.zw\);/, 'Disturb2: 0.1 × (noise1.r × N1.zw + noise2.g × N2.zw)');
  assert.match(pl, /float t20 = uTime \/ 20\.0;/, 'Disturb2 scrolls by _Time.x');
  assert.match(pl, /vec2 o1 = vec2\(d1 - uKa\.x, d1 - uKa\.z\);/, 'Anchor: disturb.r − anchor');
  assert.match(pl, /off = o \* uMainST\.xy \+ fract\(uKt\.xy \* uTime\);/, 'Anchor: pushed before the tiling, the main texture scrolls');
  assert.match(pl, /if \(uK\.w > 0\.0\) c = vec4\(0\.0, 0\.0, 0\.0, \(1\.0 - mainR\) \* uK\.w\);/, 'Erase: (1 − r) × _Strength');
  // which material takes which: Disturb2 is not doubled; the Anchor's dissolve and second disturb follow its toggles
  assert.match(pl, /const d2 = l2d && \/\\\/Disturb\\\/Disturb2 \\\(\/\.test\(sh\);/);
  assert.match(pl, /&& !d2 && \(c\._TintColor \|\| c\._MainColor\)\) for \(let i = 0; i < 4; i\+\+\) tint\[i\] \*= 2;/);
  assert.match(pl, /const useDiss = anchorL \? !!diss && f\._ToggleUseDissolve > 0 : d2 \|\| erase \? false/);
  assert.match(pl, /anchorL && dist2 && f\._ToggleUseDisturb2 > 0 \? 1 : 0, anchorL && m\.tex\._WeightTex && \(m\.kw \|\| \[\]\)\.includes\('_WEIGHT_ON'\) \? 1 : 0/);
  assert.match(pl, /sh === 'Torappu\/Particles-L2D\/Disturb\/Disturb\(CustomData\)' \|\| ramDist/);
  // Ram/Disturb(CustomData): its alpha is doubled like its colour (dp2 in the compiled program) — the L2D one's and
  // ([CUSTOM 2026-12-08] owner: "Lappland alter s3 wolf go into enemy unit, aura looks too faint") the battle one's,
  // whose programs end the same: no halving of it, in the material nor in its animated colour (ovPlan)
  assert.doesNotMatch(pl, /tint\[3\] \/= 2/);
  assert.doesNotMatch(pl, /ramCD/);
  assert.match(pl, /dissOff = off \* uHG\.y;\n    off \*= uKa\.x;/);
  assert.match(pl, /: \[l2d \? f\._DisturbInfluenceMainUV \?\? f\._DisturbScale \?\? 1 : 1, 0, 0, 0\],/, 'the battle family keeps a push of 1');
  // a Mesh-mode particle system the prefab gives no mesh draws nothing (the exporter tells it from a failed export)
  assert.match(pl, /if \(mode === 4 && !mesh && pr\.nomesh\) return;/);
  assert.match(read('tools/ofx/export.py'), /r\['nomesh'\] = 1/);
  // Unity's back-to-front order within one sorting order: a layer of a skeleton part's own order resting behind the
  // skeleton is drawn before that part
  const dynJs = read('public/js/render/dynIllust.js');
  assert.match(dynJs, /st\.src\?\._rz > REST_BEHIND && !\(st\.src\._rlo < -REST_BEHIND\)\) st\.batch\.mesh\._dynFar = true;/);
  assert.match(dynJs, /const soOf = \(ch\) => Math\.floor\(\(ch\.zIndex \|\| 0\) \/ 1000\) - \(ch\._dynFar \? 0\.5 : 0\);/);
  // eight samplers at most (what a WebGL 1 device is sure to have)
  const fs = pl.slice(pl.indexOf('const FS = `'), pl.indexOf('`;', pl.indexOf('const FS = `')));
  assert.equal(new Set([...fs.matchAll(/uniform sampler2D (\w+)/g)].map((m) => m[1])).size, 8);
  const tool = read('tools/ofx/shdump.py');
  assert.match(tool, /if \(tk\[i\] & 0x3f\) == 1:\s+# an operand modifier: 1 neg, 2 abs, 3 both/, 'a negated operand is shown negated');
});
