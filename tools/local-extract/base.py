"""The game's whole base art and sound, from the player's own Arknights client.

[CUSTOM 2026-12-11] (owner: "I want the person to download our release, extract it, open the folder, start server,
everything extracts from their arknights install. Keep our release clean of arknights assets and only extract from
official" · "the art models effects and sounds sfx and stuff should be extracted from install")

tools/fetch-assets.mjs --client writes a job file from the frozen asset plan (tools/assets/client-plan.json) and runs
`extract.py --only base --base-jobs <file>`; this module writes every file of it under public/assets (and the fonts
under public/fonts) with the plan's names, then reports what it wrote back to the job file's `.result.json`:

  files   {rel, key | stem}: the asset at a bundle container path (`dyn/…`, without its extension), or the sprite named
          `stem`. Sprites and textures become PNG, audio clips MP3 (lameenc).
  models  {key, kind, id, face, dir, skel, atlas}: Spine battle models: an operator's Front / Back from its
          chararts/<id>.ab defaultskin prefab, an enemy's from the enemy art bundles, a summon's from the battle token
          packs (extract.py write_spine: straight-alpha pages, one stem for skeleton and atlas).
  fonts   {rel, font}: the client's Font asset of that name (Arknights_Data/*.assets), its font file as is.

Nothing is guessed or substituted: a file whose asset the install does not hold is reported missing and left out (the
client draws its own stand-in).
"""
import io
import json
import os
import re
import shutil
import tempfile
import time
import wave
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import abroots  # noqa: E402

# Which bundles hold the assets under a container folder: a container path with a `[uc]…` / `[pack]…` part names its
# bundle (dyn/ui/autochess/[uc]autochesscommon/… → ui/autochess/[uc]autochesscommon.ab); the rest are packed by the
# client's hub / sprite-pack system and these globs say where (the bundles of only these are indexed, not all ~19 GB).
PREFIX_GLOBS = [
    ('dyn/arts/charavatars/', ['spritepack/ui_char_avatar_*.ab']),
    ('dyn/arts/charportraits/', ['spritepack/char_portrait_*.ab']),
    ('dyn/arts/enemies/', ['spritepack/icon_enemies_*.ab']),
    ('dyn/arts/skills/', ['spritepack/skill_icons_*.ab']),
    ('dyn/arts/camplogo/', ['spritepack/ui_camp_logo_*.ab', 'arts/camplogo/*.ab']),
    ('dyn/arts/loadingillusts/', ['arts/loadingillusts_*.ab', 'arts/loadingillusts/*.ab']),
    ('dyn/arts/', ['arts/*_hub.ab']),
    ('dyn/audio/sound_beta_2/player/', ['audio/sound_beta_2/player/*.ab']),
    ('dyn/audio/sound_beta_2/enemy/', ['audio/sound_beta_2/enemy/*.ab', 'audio/sound_beta_2/enemy/*/*.ab', 'audio/sound_beta_2/enmy_snd_*.ab']),
    ('dyn/audio/sound_beta_2/battle/', ['audio/sound_beta_2/btl_snd_*.ab']),
    ('dyn/audio/sound_beta_2/general/', ['audio/sound_beta_2/general_*.ab']),
    ('dyn/audio/sound_beta_2/customse/', ['audio/custom_se/*.ab']),
    ('dyn/audio/sound_beta_2/ambience/', ['audio/sound_beta_2/ambience*.ab']),
    ('dyn/audio/sound_beta_2/', ['audio/sound_beta_2/*.ab']),
]
ANON_GLOB = 'anon/*.bin'
# Sprites a hub lists without container paths of their own: looked up by name in these bundles
NAME_GLOBS = [
    ('dyn/arts/ui/uniequiptype/', ['spritepack/ui_equip_type*.ab']),
    ('dyn/arts/ui/subprofessionicon/', ['spritepack/ui_sub_profession_icon*.ab']),
    ('dyn/arts/loadingillusts/', ['arts/loadingillusts_*.ab']),
]
# an asset known only by name (a mirror folder that is not a client folder): looked up among these
STEM_GLOBS = ['arts/*_hub.ab', 'arts/items/*.ab', 'arts/items/*/*.ab', 'arts/ui/[[]uc[]]*.ab']
AUDIO_EXT = ('.wav', '.ogg', '.mp3')


def _stripped(path):
    return re.sub(r'\.[a-z0-9]+$', '', path.lower())


def _containers(args):
    """(rel, size, mtime, container paths) of one bundle (a worker)."""
    root, rel = args
    import aklz4  # noqa: F401
    import UnityPy
    p = abroots.path(root, rel)
    st = p.stat()
    try:
        names = sorted(UnityPy.load(str(p)).container.keys())
    except Exception:  # an unreadable bundle indexes as empty
        names = []
    return rel, st.st_size, int(st.st_mtime), names


def _direct_bundle(key):
    """The bundle a container path names itself: up to its `[uc]…` / `[pack]…` folder (+ .ab)."""
    parts = key.split('/')[1:]
    for i, part in enumerate(parts):
        if part.startswith('[uc]') or part.startswith('[pack]'):
            return '/'.join(parts[:i + 1]) + '.ab'
    return None


def index_globs(files):
    """The bundle globs whose containers the plan's files need indexed."""
    out = set()
    for job in files:
        key = job.get('key')
        if not key:
            if job.get('stem'):
                out.update(STEM_GLOBS)
            continue
        if _direct_bundle(key) or _voice_bundle(key):
            continue
        m = re.match(r'^dyn/audio/sound_beta_2/music/([^/]+)/', key)
        if m:
            out.add(f'audio/sound_beta_2/music/{m.group(1)}/*.ab')
            continue
        for prefix, globs in PREFIX_GLOBS:
            if key.startswith(prefix):
                out.update(globs)
                break
        if not key.startswith('dyn/audio/'):
            out.add(key.split('/', 1)[1].rsplit('/', 1)[0] + '/*.ab')  # the asset's own folder (a hub of its own)
        # [CUSTOM 2026-12-14] (owner: "the refresh button has no sound") the client keeps some assets in anonymous
        # bundles (anon/<md5>.bin, ~100 small files) instead of their folder's bundles — the message box's sound
        # general/g_ui/g_ui_popup is one: those are indexed too
        out.add(ANON_GLOB)
    return sorted(out)


def container_index(ab_root, cache_file, workers, log, globs):
    """stripped container path → (bundle rel, container path), over the bundles of `globs`; cached per bundle by
    size + mtime."""
    try:
        cache = json.loads(Path(cache_file).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        cache = {}
    rels = sorted({abroots.rel(ab_root, p) for g in globs for p in abroots.glob(ab_root, g) if p.is_file()})
    todo = []
    for rel in rels:
        st = abroots.path(ab_root, rel).stat()
        c = cache.get(rel)
        if not c or c.get('size') != st.st_size or c.get('mtime') != int(st.st_mtime):
            todo.append((str(ab_root), rel))
    if todo:
        t0 = time.time()
        log(f'  indexing {len(todo)} of {len(rels)} bundles …')
        if workers > 1 and len(todo) > 4:
            with ProcessPoolExecutor(max_workers=workers) as pool:
                results = list(pool.map(_containers, todo, chunksize=8))
        else:
            results = [_containers(a) for a in todo]
        for rel, size, mtime, names in results:
            cache[rel] = {'size': size, 'mtime': mtime, 'names': names}
        log(f'  container index: {len(todo)} bundles read in {time.time() - t0:.1f}s')
        Path(cache_file).parent.mkdir(parents=True, exist_ok=True)
        Path(cache_file).write_text(json.dumps({r: cache[r] for r in rels if r in cache}), encoding='utf-8')
    out = {}
    for rel in rels:
        for n in cache.get(rel, {}).get('names', []):
            out.setdefault(_stripped(n), (rel, n))
    return out


def _voice_bundle(key):
    """dyn/audio/sound_beta_2/<voice dir>/<char>/<line> → the operator's own voice pack."""
    m = re.match(r'^dyn/(audio/sound_beta_2/voice[^/]*)/([^/]+)/[^/]+$', key)
    return f'{m.group(1)}/{m.group(2)}.ab' if m else None


def _mp3(wav_bytes):
    import lameenc
    with wave.open(io.BytesIO(wav_bytes)) as w:
        ch, rate, width, frames = w.getnchannels(), w.getframerate(), w.getsampwidth(), w.readframes(w.getnframes())
    if width != 2:
        raise ValueError(f'{8 * width}-bit PCM')
    enc = lameenc.Encoder()
    enc.set_bit_rate(128 if ch > 1 else 96)
    enc.set_in_sample_rate(rate)
    enc.set_channels(ch)
    enc.set_quality(2)
    return enc.encode(frames) + enc.flush()


def _write(target, data):
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(target.name + '.tmp')
    tmp.write_bytes(data)
    os.replace(tmp, target)


def _export_bundle(args):
    """Write the wanted assets of one bundle: [(rel, container path or key)] → (written rels, problems). Each is found
    by its container path (with or without the extension), else, in a bundle whose sprites carry no container path of
    their own (a [uc] UI pack, a hub), by the sprite's name — the last part of the key — preferring a Sprite to a
    Texture2D of that name."""
    root, assets_root, bundle_rel, wanted = args
    import aklz4  # noqa: F401
    import UnityPy
    written, problems = [], []
    try:
        env = UnityPy.load(str(abroots.path(root, bundle_rel)))
        by_path = {_stripped(k): v for k, v in env.container.items()}
    except Exception as err:
        return written, [f'{bundle_rel}: {err}']
    by_name = None
    for rel, cpath in wanted:
        try:
            obj = by_path.get(_stripped(cpath))
            if obj is None:
                if by_name is None:
                    by_name = {}
                    for o in env.objects:
                        if o.type.name in ('Sprite', 'Texture2D', 'AudioClip'):
                            try:
                                n = o.peek_name() if hasattr(o, 'peek_name') else o.read().m_Name
                            except Exception:
                                continue
                            if n:
                                prev = by_name.get(n.lower())
                                if prev is None or (prev.type.name != 'Sprite' and o.type.name == 'Sprite'):
                                    by_name[n.lower()] = o
                obj = by_name.get(_stripped(cpath).rsplit('/', 1)[-1])
            if obj is None:
                problems.append(f'{rel}: {cpath} not in {bundle_rel}')
                continue
            data = obj.read()
            kind = obj.type.name
            target = Path(assets_root) / rel
            if kind in ('Sprite', 'Texture2D'):
                buf = io.BytesIO()
                im = data.image
                # [CUSTOM 2026-12-14] (owner: "i needed content comparison" — the settle screen's white flag came out
                # black) an Alpha8 texture holds coverage only: Unity samples it as white × alpha, so it is written
                # white (it decoded as black RGB)
                tex = data.m_RD.texture.read() if kind == 'Sprite' else data
                if int(getattr(tex, 'm_TextureFormat', 0)) == 1:
                    from PIL import Image
                    im = Image.merge('RGBA', (*[Image.new('L', im.size, 255)] * 3, im.convert('RGBA').getchannel('A')))
                im.save(buf, format='PNG')
                _write(target, buf.getvalue())
            elif kind == 'AudioClip':
                samples = data.samples
                if not samples:
                    problems.append(f'{rel}: {cpath} has no samples')
                    continue
                _write(target, _mp3(next(iter(samples.values()))))
            elif kind == 'TextAsset':
                raw = data.m_Script
                _write(target, raw.encode('utf-8', 'surrogateescape') if isinstance(raw, str) else bytes(raw))
            else:
                problems.append(f'{rel}: {cpath} is a {kind}')
                continue
            written.append(rel)
        except Exception as err:
            problems.append(f'{rel}: {err}')
    return written, problems


def export_files(ab_root, assets_root, jobs, index, workers, log, force=False):
    """The plan's files: grouped by bundle, each bundle decoded once (in parallel)."""
    stems = {}
    for k, (rel, cpath) in index.items():
        stems.setdefault(k.rsplit('/', 1)[-1], []).append((rel, cpath))
    by_bundle, missing, skipped = {}, [], 0
    for job in jobs:
        if not force and (Path(assets_root) / job['rel']).is_file():
            skipped += 1
            continue
        hit = None
        key = job.get('key')
        if key:
            hit = index.get(key)
            # a bundle its path names (a [uc] / [pack] folder, an operator's voice pack): opened by path, the clip's or
            # sprite's real container path (its extension) resolved in the worker
            own = None if hit else (_direct_bundle(key) or _voice_bundle(key))
            if own and abroots.find(ab_root, own):
                hit = (own, key)
        elif job.get('stem'):
            found = stems.get(job['stem'], [])
            hit = found[0] if len(found) == 1 else None
            if len(found) > 1:
                missing.append(f"{job['rel']}: '{job['stem']}' is ambiguous ({len(found)} sprites)")
                continue
            if not hit:
                # a sprite of that name in the hubs (their sprites carry no container path)
                cands = [abroots.rel(ab_root, f) for g in STEM_GLOBS for f in abroots.glob(ab_root, g)]
                for b in cands:
                    by_bundle.setdefault(b, []).append((job['rel'], 'dyn/' + job['stem']))
                if cands:
                    continue
        if not hit and key:
            # a hub's own bundle (dyn/arts/rarity_hub/… → arts/rarity_hub.ab), or the sprite packs a hub points into:
            # the sprite is found by its name there
            parts = key.split('/')
            hub = f'arts/{parts[2]}.ab' if len(parts) == 4 and parts[1] == 'arts' and parts[2].endswith('_hub') else None
            cands = [hub] if hub and abroots.find(ab_root, hub) else []
            for prefix, globs in NAME_GLOBS:
                if key.startswith(prefix):
                    cands += [abroots.rel(ab_root, f) for g in globs for f in abroots.glob(ab_root, g)]
            for b in cands:
                by_bundle.setdefault(b, []).append((job['rel'], key))
            if cands:
                continue
        if not hit:
            missing.append(job['rel'])
            continue
        by_bundle.setdefault(hit[0], []).append((job['rel'], hit[1]))
    # voice packs: the clip's real container path (its extension) is only known once the pack is open
    tasks = [(str(ab_root), str(assets_root), b, w) for b, w in sorted(by_bundle.items())]
    written, problems = [], []
    t0 = time.time()
    if workers > 1 and len(tasks) > 4:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            for i, (w, p) in enumerate(pool.map(_export_bundle, tasks, chunksize=4)):
                written += w
                problems += p
                if (i + 1) % 200 == 0:
                    log(f'  {i + 1}/{len(tasks)} bundles, {len(written)} files ({time.time() - t0:.0f}s)')
    else:
        for t in tasks:
            w, p = _export_bundle(t)
            written += w
            problems += p
    # a file looked for in several packs is reported only when no pack had it
    done = set(written)
    problems = [p for p in problems if p.split(':', 1)[0] not in done]
    return written, missing + problems, skipped


def export_models(ab_root, assets_root, models, log, force=False):
    """The plan's Spine models → {model key: {pngs: [rel], pma: False}} (and the problems)."""
    import aklz4  # noqa: F401
    import UnityPy
    from extract import prefab_spine_nodes, pick_spine_node, write_spine, export_enemy_spines, export_token_spines, ENEMY_SPINE_SUB, TOKEN_SPINE_SUB

    out, problems = {}, []
    assets_root = Path(assets_root)

    def place(m, src_dir, files):
        """Copy one written model into the plan's folder: skeleton and atlas under the plan's names (one stem), the
        pages as written (the atlas names them)."""
        skel = next((f for f in files if f.endswith('.skel')), None)
        atlas = next((f for f in files if f.endswith('.atlas')), None)
        if not skel or not atlas:
            problems.append(f"{m['key']}: incomplete model")
            return
        dest = assets_root / m['dir']
        dest.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(Path(src_dir) / skel, assets_root / m['skel'])
        shutil.copyfile(Path(src_dir) / atlas, assets_root / m['atlas'])
        pngs = []
        for f in sorted(files):
            if f.endswith('.png'):
                shutil.copyfile(Path(src_dir) / f, dest / f)
                pngs.append(m['dir'] + f)
        out[m['key']] = {'pngs': pngs, 'pma': False}

    def done(m):
        return not force and (assets_root / m['skel']).is_file() and (assets_root / m['atlas']).is_file()

    with tempfile.TemporaryDirectory(prefix='sp-base-models-') as tmp:
        tmp = Path(tmp)
        # operators: Front / Back of the defaultskin prefab
        ops = {}
        for m in models:
            if m['kind'] == 'op' and not done(m):
                ops.setdefault(m['id'], []).append(m)
        for cid, faces in sorted(ops.items()):
            bundle = abroots.find(ab_root, f'chararts/{cid}.ab')
            if bundle is None:
                problems += [f"{m['key']}: chararts/{cid}.ab not in the install" for m in faces]
                continue
            try:
                env = UnityPy.load(str(bundle))
                objects = {o.path_id: o for o in env.objects}
                ref = next((v for k, v in env.container.items() if k.endswith(f'/{cid}/defaultskin.prefab')), None)
                nodes = prefab_spine_nodes(ref.read_typetree(), objects) if ref else []
                for m in faces:
                    node = next((n for n in nodes if n[0].lower() == m['face']), None)
                    # [CUSTOM 2026-12-13] an operator drawn from one side only (浊心斯卡蒂: one renderer named Spine,
                    # no Front / Back) — its one model is the front one
                    if node is None and m['face'] == 'front' and not any(n[0].lower() in ('front', 'back') for n in nodes):
                        node = pick_spine_node(nodes)
                    sda = objects.get(node[2]['m_PathID']) if node and not node[2].get('m_FileID') else None
                    if sda is None:
                        problems.append(f"{m['key']}: no {m['face']} model in {cid}'s prefab")
                        continue
                    groups = {}
                    sub = f"op/{cid}/{m['face']}"
                    if write_spine(objects, sda.read_typetree(), sub, cid, tmp, groups, lambda *_: None):
                        place(m, tmp / sub, list(groups.get(sub, {})))
                    else:
                        problems.append(f"{m['key']}: model unreadable")
            except Exception as err:
                problems.append(f'{cid}: {err}')
        # enemies and summons: the existing exporters, into a stage
        for kind, fn, sub in (('enemy', export_enemy_spines, ENEMY_SPINE_SUB), ('token', export_token_spines, TOKEN_SPINE_SUB)):
            want = [m for m in models if m['kind'] == kind and not done(m)]
            if not want:
                continue
            groups = {}
            fn(ab_root, tmp, groups, lambda *_: None, sorted({m['id'] for m in want}))
            for m in want:
                g = f"{sub}/{m['id']}"
                if g in groups:
                    place(m, tmp / g, list(groups[g]))
                else:
                    problems.append(f"{m['key']}: not in the install")
    log(f'  Spine models: {len(out)} written, {len(problems)} problems')
    return out, problems


def export_fonts(ab_root, fonts_root, fonts, log):
    """The client's Font assets by name (Arknights_Data/*.assets) → public/fonts/<rel>."""
    import aklz4  # noqa: F401
    import UnityPy
    data_dir = abroots.install_data(ab_root)
    want = {f['font']: f for f in fonts if f.get('font')}
    written, problems = [], []
    if data_dir is None:
        return written, [f'{f["rel"]}: no Arknights_Data folder beside the bundles' for f in fonts]
    for f in sorted(data_dir.glob('*.assets')):
        if not want:
            break
        try:
            env = UnityPy.load(str(f))
        except Exception:
            continue
        for obj in env.objects:
            if obj.type.name != 'Font':
                continue
            font = obj.read()
            job = want.get(font.m_Name)
            data = bytes(getattr(font, 'm_FontData', b'') or b'')
            if job and data:
                _write(Path(fonts_root) / job['rel'], data)
                written.append(job['rel'])
                del want[font.m_Name]
                log(f'  font {font.m_Name} -> {job["rel"]} ({len(data)} B)')
    problems += [f'{j["rel"]}: font {name} not in the install' for name, j in want.items()]
    return written, problems


def export(ab_root, out_root, groups, log, jobs_file, workers=None, force=False):
    """extract.py --only base: run the job file, write `<jobs_file>.result.json`. Returns the number of files written."""
    jobs = json.loads(Path(jobs_file).read_text(encoding='utf-8'))
    assets_root, fonts_root = Path(jobs['assetsRoot']), Path(jobs['fontsRoot'])
    workers = workers or max(1, min(8, (os.cpu_count() or 2) - 1))
    t0 = time.time()
    index = container_index(ab_root, jobs['indexCache'], workers, log, index_globs(jobs['files']))
    log(f'  {len(index)} client assets indexed')
    written, file_problems, skipped = export_files(ab_root, assets_root, jobs['files'], index, workers, log, force)
    log(f'  files: {len(written)} written, {skipped} already there, {len(file_problems)} missing or unreadable ({time.time() - t0:.0f}s)')
    models, model_problems = export_models(ab_root, assets_root, jobs['models'], log, force)
    fonts, font_problems = export_fonts(ab_root, fonts_root, jobs['fonts'], log)
    result = {'written': len(written), 'skipped': skipped, 'models': models, 'fonts': fonts,
              'problems': file_problems + model_problems + font_problems}
    Path(str(jobs_file) + '.result.json').write_text(json.dumps(result), encoding='utf-8')
    return len(written) + len(models) + len(fonts)
