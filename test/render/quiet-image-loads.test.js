// test/render/quiet-image-loads.test.js — (user report 2026-10-30) a missing image no longer becomes an unhandled
// rejection (the "Unexpected error" toast): render/app/pixi.js quietImageLoads marks Pixi's autoLoad promise handled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietImageLoads } from '../../public/js/render/app/pixi.js';

test('Texture.from / BaseTexture.from: a failing image load is handled, the texture still reports it', async () => {
  const seen = [];
  const onRej = (r) => seen.push(r);
  process.on('unhandledRejection', onRej);
  try {
    const base = () => {
      const failure = { type: 'error' };
      const b = { resource: { _load: Promise.reject(failure) }, valid: false };
      return b;
    };
    const P = { BaseTexture: { from: () => base() }, Texture: { from: () => ({ baseTexture: base() }) } };
    quietImageLoads(P);
    quietImageLoads(P);   // once only
    const b = P.BaseTexture.from('/missing.webp');
    const t = P.Texture.from('/missing.png');
    assert.equal(b.valid, false);
    assert.equal(t.baseTexture.valid, false);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(seen, [], 'no unhandled rejection');
  } finally { process.off('unhandledRejection', onRej); }
});

test('the app\'s global handler records a bare DOM Event rejection without the toast', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/main.js', import.meta.url), 'utf8');
  assert.match(src, /err instanceof Event\) \{[^}]*console\.warn\('\[app\] ignored load-error rejection'/);
});
