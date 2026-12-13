// [CUSTOM 2026-12-12] (owner: "make it so that it checks the usual location, and if it doesn't exist, run a command to
// install it, or prompt the user to do something that installs it for them") setup's search for a Windows Python that
// is installed but not on PATH, and the winget command it offers when there is none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { windowsPythonPaths, WINGET_PYTHON, localArtMissing, assessLocal } from '../tools/setup.mjs';

test('windowsPythonPaths: the usual install folders, newest version first', () => {
  const env = { SystemDrive: 'C:', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', ProgramFiles: 'C:\\Program Files' };
  const dirs = {
    'C:\\': ['Python314', 'Python27', 'Windows', 'Python38-32'],
    'C:\\Users\\me\\AppData\\Local\\Programs\\Python': ['Python312', 'Launcher'],
    'C:\\Program Files': ['Python311', 'Git'],
  };
  const out = windowsPythonPaths(env, (d) => dirs[d] || []);
  assert.deepEqual(out, [
    'C:\\Python314\\python.exe',
    'C:\\Users\\me\\AppData\\Local\\Programs\\Python\\Python312\\python.exe',
    'C:\\Program Files\\Python311\\python.exe',
    'C:\\Python38-32\\python.exe',
  ]);
});

test('windowsPythonPaths: nothing installed, nothing returned; a missing folder is no error', () => {
  assert.deepEqual(windowsPythonPaths({ SystemDrive: 'D:' }, () => []), []);
  assert.deepEqual(windowsPythonPaths({}, (d) => { if (d !== 'C:\\') throw new Error('unexpected'); return []; }), []);
});

test('the install offered is a per-user winget install of Python 3', () => {
  assert.equal(WINGET_PYTHON[0], 'install');
  assert.ok(WINGET_PYTHON.includes('Python.Python.3.12'));
  assert.ok(WINGET_PYTHON.join(' ').includes('--scope user'));
});

test('a local manifest with only the battlefield scenes in it still needs the art extract', () => {
  const scenesOnly = assessLocal({ groups: { 'scene/act1autochess_m01': [] }, count: 0 }, null);
  const missing = localArtMissing(scenesOnly);
  assert.ok(missing.length > 0, 'the non-scene groups are reported missing');
  assert.ok(missing.every((g) => !g.startsWith('scene/')));
  assert.deepEqual(localArtMissing({ missingGroups: ['scene/a', 'scene/b'] }), []);
  assert.deepEqual(localArtMissing(null), []);
});

test('battlefield scenes that are already extracted are not extracted again on a plain start', async () => {
  const { readFileSync } = await import('node:fs');
  const { sceneInstallPlan } = await import('../tools/setup.mjs');
  const src = readFileSync(new URL('../tools/setup.mjs', import.meta.url), 'utf8');
  assert.match(src, /local: 'ask', scenes: 'auto'/, 'the default is not force');
  assert.equal(sceneInstallPlan({ hasScenes: true, force: false, yes: true, client: true, python: true }).run, false);
  assert.equal(sceneInstallPlan({ hasScenes: false, force: false, yes: true, client: true, python: true }).run, true);
});
