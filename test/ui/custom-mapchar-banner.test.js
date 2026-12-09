// [CUSTOM] (owner's report 2026-11-20: 预备干员-医疗's card was still the old one) a band map character opens the game's side
// banner like a chess: the operator art, the status part (class box, stats, range, HP) and its 技能 / 特性 / 天赋
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};
const { MapCharBannerBlocks, resolveDetail } = await import('../../public/js/ui/detailPanel.js');
const { isBannerDetail } = await import('../../public/js/screens/game.js');
const { data } = await import('../../public/js/data.js');

const flat = (v, out = []) => {
  if (v == null || typeof v === 'boolean') return out;
  if (typeof v === 'string' || typeof v === 'number') { out.push(String(v)); return out; }
  if (Array.isArray(v)) { for (const x of v) flat(x, out); return out; }
  if (typeof v === 'object') {
    if (typeof v.props?.class === 'string') out.push(`<${v.props.class}>`);
    if (typeof v.props?.text === 'string') out.push(v.props.text);
    if (typeof v.type === 'function' && ['ChessBanner', 'Section'].includes(v.type.name)) flat(v.type(v.props), out);
    if (Array.isArray(v.props?.blocks)) flat(v.props.blocks, out);
    flat(v.props?.children, out);
  }
  return out;
};

test('预备干员-医疗 / Touch: the side banner (obanner), not the old card', async () => {
  await data.loadAll('tokens', 'assets', 'chess');
  for (const id of ['char_605_cmedic', 'char_613_acmedc']) {
    const detail = resolveDetail({ kind: 'unit', unit: { id: 91, side: 'ally', defId: id } }, new Map());
    assert.equal(detail.type, 'token');
    assert.equal(isBannerDetail(detail), true, `${id}: a banner detail (side-by camera, left dock)`);
    const blocks = MapCharBannerBlocks({ token: detail.token });
    assert.deepEqual(blocks.map((b) => b.key), ['head', 'skill', 'trait', ...(detail.token.talents?.length ? ['talents'] : [])].filter((k) => blocks.some((b) => b.key === k)));
    assert.equal(blocks[0].key, 'head', `${id}: the status part first`);
    assert.ok(blocks.some((b) => b.key === 'skill'), `${id}: its skill`);
  }
  const src = readFileSync(path.join(ROOT, 'public/js/ui/detailPanel.js'), 'utf8');
  assert.match(src, /detail\.token\.kind === 'mapChar'\) \{\n[^]*?class=\$\{cx\('obanner'/, 'DetailPanel draws it as the side banner');
  {
  }
});
