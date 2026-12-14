"""tools/local-extract/skin_audio.py — [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany
the outfits") the sounds and the voice an outfit brings, read out of the game install.

  python3 tools/local-extract/skin_audio.py --game <install dir | AB root> [--manifest data/local-assets.json]
                                             [--out public/assets/local]

(`extract.py --only skins` runs it after the outfits themselves.) Needs `node` and `ffmpeg` on the PATH; without
ffmpeg nothing is written and the outfits keep their operators' sounds.

What an outfit can bring (see skin-audio.mjs, which builds the tables this file turns into a manifest):
  * its own SOUNDS — the battle prefab's audio hook swaps sound banks (能天使 / 艾雅法拉 / 澄闪's Sanrio outfits: shots,
    impacts, skill sounds; 归溟幽灵鲨 boc#6: no withdraw / death sound);
  * its own VOICE — skin_table voiceId with voiceType ALL: every line re-recorded (17 outfits of the roster);
  * VOICED sounds — a bank sung / spoken in the dub the unit speaks (浊心斯卡蒂's song, her outfit's; 伊桑's laugh).

How the tables are made — nothing about which role takes which sound is decided here: each variant is the game's audio
table with banks renamed, and the project's own generators run on it (skin-audio.mjs: the manifest's unit table and its
pools; here tools/assets/unitsfx.py: the official per-skill table, tools/assets/sfxbanks.py: the per-file bank settings).
What is stored is the DIFFERENCE to the same build of the unmodified table — a patch (null = the entry goes) the client
lays over the tables it already has (audio.js), so the fixes those carry stay.

Written into the local manifest:
  chars[charId].skins[skinId].sfx   = { units, official, named, pools, banks, generic: { born|die|withdraw: url|null } }
  chars[charId].skins[skinId].voice = { id, <dub>: { slot: url | [urls] }, fx: { <dub>: { units, official, named, pools, banks } } }
  chars[charId].voiceFx             = { <dub>: { units, … } }      (an operator's own voiced sounds)
Files: <out>/audio/voice/<dub>/<voice id>/cn_0NN.mp3 | fx_0NN.mp3, <out>/audio/sfx/<path>.mp3. A sound the project
already ships (public/assets/audio/sfx) keeps its URL and is not extracted again.

Only the dubs the install holds can be read (audio/sound_beta_2/voice = jp, voice_cn, voice_en, voice_kr: the game
downloads a voice pack when it is chosen in its settings) — an outfit's voice in a dub that is not installed is left out,
and the client falls back (audio.js voiceLine).
"""
import argparse
import contextlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / 'tools' / 'assets'))

SOUND_ROOT = 'audio/sound_beta_2'
# the voice folders of the install → the client's dub (public/js/voicePrefs.js VOICE_LANGS)
VOICE_DIRS = {'voice': 'jp', 'voice_cn': 'cn', 'voice_en': 'en', 'voice_kr': 'kr'}
DIR_OF = {v: k for k, v in VOICE_DIRS.items()}
SFX_URL = '/assets/audio/sfx/'
LOCAL_URL = '/assets/local/'
SUB_SFX, SUB_VOICE = 'audio/sfx', 'audio/voice'
# mp3 bitrates: the project's own files are 64 kbps mono; a spoken line a little over that, music-like sounds per channel
RATE_LINE, RATE_SOUND = '80k', '64k'


def safe(name):
    """tools/assets/sources.mjs safeName: [A-Za-z0-9._-], everything else '_'."""
    return re.sub(r'[^A-Za-z0-9._-]', '_', str(name)) or '_'


def safe_path(rel):
    return '/'.join(safe(x) for x in str(rel).split('/'))


def rel_of(asset):
    """An audio_data asset → its path under sound_beta_2, lower case, no extension (audio/Sound_Beta_2/Player/x → player/x)."""
    p = re.sub(r'^audio/sound_beta_2/', '', (asset or '').replace('\\', '/'), flags=re.I).lower()
    return re.sub(r'\.(mp3|wav|ogg)$', '', p)


def diff(base, var):
    """The patch that turns `base` into `var`: nested dicts key by key, anything else whole; a key `var` lacks → None.
    Returns None when they are equal."""
    if isinstance(base, dict) and isinstance(var, dict):
        out = {}
        for k in var:
            if k not in base:
                out[k] = var[k]
            else:
                d = diff(base[k], var[k])
                if d is not None:
                    out[k] = d
        for k in base:
            if k not in var:
                out[k] = None
        return out or None
    return None if base == var else var


class Clips:
    """The install's audio clips by their path under sound_beta_2. A clip `a/b/c` is in a bundle a/b.ab or a/b_<n>.ab
    (player/p_atk_5.ab holds player/p_atk/…; voice_en/<voice id>.ab the lines of one voice set)."""

    def __init__(self, roots, log):
        self.roots, self.log = [Path(r) for r in roots], log
        self.index = {}       # rel → (bundle, path id)
        self.scanned = set()  # 'a/b'
        self.envs = {}

    def _bundles(self, group):
        a, _, b = group.partition('/')
        want = b.lower()
        out = []
        for root in self.roots:
            d = root / SOUND_ROOT / a
            if not d.is_dir():
                # (case: the install's folders are lower case; a copy may not be)
                d = next((x for x in (root / SOUND_ROOT).glob('*') if x.is_dir() and x.name.lower() == a.lower()), None) if (root / SOUND_ROOT).is_dir() else None
                if d is None:
                    continue
            for f in sorted(d.iterdir()):
                stem = f.name.lower()
                if not stem.endswith('.ab'):
                    continue
                stem = stem[:-3]
                if stem == want or re.fullmatch(re.escape(want) + r'_\d+', stem):
                    out.append(f)
        return out

    def _env(self, bundle):
        import aklz4  # noqa: F401  (registers the LZ4AK decoder)
        import UnityPy
        key = str(bundle)
        if key not in self.envs:
            if len(self.envs) > 6:
                self.envs.pop(next(iter(self.envs)))
            self.envs[key] = UnityPy.load(key)
        return self.envs[key]

    def _scan(self, group):
        if group in self.scanned:
            return
        self.scanned.add(group)
        prefix = f'dyn/{SOUND_ROOT}/'
        for bundle in self._bundles(group):
            try:
                env = self._env(bundle)
            except Exception as e:  # noqa: BLE001  (a bundle that does not load is a missing sound, reported below)
                self.log(f'  ! {bundle.name}: {e}')
                continue
            for o in env.objects:
                if o.type.name != 'AudioClip':
                    continue
                c = (o.container or '').lower()
                if not c.startswith(prefix):
                    continue
                self.index.setdefault(re.sub(r'\.(mp3|wav|ogg)$', '', c[len(prefix):]), (bundle, o.path_id))

    def has_group(self, group):
        return bool(self._bundles(group))

    def wav(self, rel):
        """The clip's decoded audio (wav bytes), or None."""
        parts = rel.split('/')
        if len(parts) < 3:
            return None
        self._scan('/'.join(parts[:2]))
        hit = self.index.get(rel)
        if not hit:
            return None
        bundle, pid = hit
        for o in self._env(bundle).objects:
            if o.path_id == pid:
                samples = o.read().samples
                return next(iter(samples.values()), None) if samples else None
        return None


def encode(wav, dest, rate, mono):
    """wav bytes → mp3 at `dest` (written beside it first: a broken run leaves no half file)."""
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + '.part')
    ch = 1 if mono else min(2, max(1, _channels(wav)))
    args = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'wav', '-i', 'pipe:0', '-vn', '-codec:a', 'libmp3lame',
            '-ac', str(ch), '-b:a', f'{int(rate[:-1]) * ch}k']
    r = subprocess.run(args + ['-f', 'mp3', str(tmp)], input=wav, capture_output=True, check=False)
    if r.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        with contextlib.suppress(OSError):
            tmp.unlink()
        raise RuntimeError(r.stderr.decode('utf8', 'replace').strip()[:200] or 'ffmpeg failed')
    os.replace(tmp, dest)


def _channels(wav):
    return int.from_bytes(wav[22:24], 'little') if len(wav) > 24 and wav[:4] == b'RIFF' else 1


def run_tables(chars, tmp, log, node='node'):
    """skin-audio.mjs on these outfits → its variants document."""
    man = Path(tmp) / 'manifest.json'
    man.write_text(json.dumps({'chars': chars}), encoding='utf8')
    out = Path(tmp) / 'variants'
    r = subprocess.run([node, str(HERE / 'skin-audio.mjs'), '--manifest', str(man), '--out', str(out)],
                       capture_output=True, text=True, cwd=str(ROOT), check=False)
    if r.returncode != 0:
        raise RuntimeError('skin-audio.mjs: ' + (r.stderr or r.stdout).strip()[-400:])
    return json.loads((out / 'variants.json').read_text(encoding='utf8'))


def official_of(audio_file, tmp):
    """tools/assets/unitsfx.py on an audio table → { chars, named } (its output file redirected)."""
    import unitsfx
    keep, dest = unitsfx.OUT, str(Path(tmp) / 'unitsfx.json')
    unitsfx.OUT = dest
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            unitsfx.main(str(audio_file))
    finally:
        unitsfx.OUT = keep
    return json.loads(Path(dest).read_text(encoding='utf8'))


def file_banks(audio_file, tmp):
    """tools/assets/sfxbanks.py on an audio table → { '/assets/audio/sfx/<path>.mp3': [max, pop, lo, hi, delay] }."""
    import sfxbanks
    keep, dest = sfxbanks.OUT, str(Path(tmp) / 'banks.json')
    sfxbanks.OUT = dest
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            sfxbanks.main(str(audio_file))
    finally:
        sfxbanks.OUT = keep
    return json.loads(Path(dest).read_text(encoding='utf8'))


class Builder:
    def __init__(self, ab_root, out_root, log):
        import chararts
        self.out_root, self.log = Path(out_root), log
        self.clips = Clips(chararts.bundle_roots(ab_root), log)
        self.shipped = ROOT / 'public' / 'assets' / 'audio' / 'sfx'
        self.files = 0
        self.missing = []
        self.url = {}   # rel (raw, lower, no extension) → url | None

    def dubs(self):
        return [dub for d, dub in VOICE_DIRS.items() if any((r / SOUND_ROOT / d).is_dir() for r in self.clips.roots)]

    def sound(self, rel, line=False):
        """A sound's URL: the project's own file when it ships it, else extracted from the install; None when neither has it."""
        rel = rel_of(rel)
        if rel in self.url:
            return self.url[rel]
        top = rel.split('/')[0]
        url = None
        if top in VOICE_DIRS:
            # a clip of a voice bundle: audio/voice/<dub>/<voice id>/<clip>.mp3
            sub = f"{SUB_VOICE}/{VOICE_DIRS[top]}/{safe_path(rel.split('/', 1)[1])}.mp3"
        else:
            sp = safe_path(rel) + '.mp3'
            if (self.shipped / sp).is_file():
                url = SFX_URL + sp
            sub = f'{SUB_SFX}/{sp}'
        if url is None:
            wav = self.clips.wav(rel)
            if wav:
                try:
                    encode(wav, self.out_root / sub, RATE_LINE if line else RATE_SOUND, mono=line)
                    url = LOCAL_URL + sub
                    self.files += 1
                except RuntimeError as e:
                    self.log(f'  ! {rel}: {e}')
            if url is None:
                self.missing.append(rel)
        self.url[rel] = url
        return url


TABLES = HERE / 'skin-audio-tables.json'


def _urls(x, out):
    if isinstance(x, str):
        if x.startswith('/assets/local/audio/') and x.endswith('.mp3'):
            out.add(x)
    elif isinstance(x, dict):
        for k, v in x.items():
            _urls(k, out)
            _urls(v, out)
    elif isinstance(x, list):
        for v in x:
            _urls(v, out)
    return out


def build_from_tables(ab_root, out_root, chars, log):
    """[CUSTOM 2026-12-13] (owner: "do whatever it takes for the repo to have the tools needed for a fresh install to
    match the game, one to one") The outfits' sounds and voices without ffmpeg and without the downloaded game tables:
    skin-audio-tables.json holds the records this tool made on a computer that had both (which sound an outfit swaps,
    its voice lines per dub, the operators' voiced sounds — names and numbers) and the list of the audio files they
    name with where each is in the install. The files are extracted with the base extractor (MP3 by lameenc); a record,
    or a dub of it, is added only when every file it names came out (a voice pack that is not installed is left out).
    → the number of files written."""
    import base
    doc = json.loads(TABLES.read_text(encoding='utf8'))
    assets_root = Path(out_root).resolve().parent
    with tempfile.TemporaryDirectory(prefix='skin-audio-') as tmp:
        jobs = Path(tmp) / 'jobs.json'
        jobs.write_text(json.dumps({'assetsRoot': str(assets_root), 'fontsRoot': str(Path(tmp) / 'fonts'),
                                    # ([CUSTOM 2026-12-14] the base pass's index of where each sound is: bundles it
                                    # already read are not read again)
                                    'indexCache': str(ROOT / '.cache' / 'client-containers.json'), 'files': doc['files'], 'models': [], 'fonts': []}),
                        encoding='utf8')
        n = base.export(ab_root, assets_root, {}, lambda *_: None, str(jobs))
    have = lambda rec: all((assets_root / u[len('/assets/'):]).is_file() for u in _urls(rec, set()))  # noqa: E731
    kept = {'sfx': 0, 'voice': 0, 'voiceFx': 0}
    for cid, src in doc['chars'].items():
        c = chars.get(cid)
        if not isinstance(c, dict):
            continue
        vfx = {dub: rec for dub, rec in (src.get('voiceFx') or {}).items() if have(rec)}
        if vfx:
            c['voiceFx'] = vfx
            kept['voiceFx'] += 1
        for sid, rec in (src.get('skins') or {}).items():
            skin = (c.get('skins') or {}).get(sid)
            if not isinstance(skin, dict):
                continue
            if rec.get('sfx') and have(rec['sfx']):
                skin['sfx'] = rec['sfx']
                kept['sfx'] += 1
            v = rec.get('voice')
            if v:
                out = {k: val for k, val in v.items() if k in ('id',) or (k != 'fx' and have(val))}
                fx = {dub: r for dub, r in (v.get('fx') or {}).items() if have(r)}
                if fx:
                    out['fx'] = fx
                if len(out) > 1:
                    skin['voice'] = out
                    kept['voice'] += 1
    log(f"outfit sounds / voices: {n} files written; {kept['sfx']} outfits with their own sounds, {kept['voice']} with their own voice, "
        f"{kept['voiceFx']} operators with voiced sounds (from skin-audio-tables.json)")
    return n


def build(ab_root, out_root, chars, log, node='node'):
    """Adds `sfx` / `voice` to the outfit records of `chars` (the local manifest's, skins.finish) and `voiceFx` to the
    operators with voiced sounds; extracts the audio they name under `out_root`. → the number of files written."""
    # (the generator below needs ffmpeg and the game tables a maintainer downloads; an install has neither)
    if TABLES.is_file() and (not shutil.which('ffmpeg') or not (ROOT / '.cache' / 'gamedata' / 'excel' / 'audio_data.json').is_file()):
        return build_from_tables(ab_root, out_root, chars, log)
    if not shutil.which('ffmpeg'):
        log('outfit sounds / voices: skipped — ffmpeg is not on the PATH (the outfits keep their operators\' sounds)')
        return 0
    if not shutil.which(node):
        log('outfit sounds / voices: skipped — node is not on the PATH')
        return 0
    b = Builder(ab_root, out_root, log)
    have_dubs = b.dubs()
    with tempfile.TemporaryDirectory(prefix='skin-audio-') as tmp:
        doc = run_tables(chars, tmp, log, node)
        variants = doc.get('variants') or []
        base_audio = ROOT / '.cache' / 'gamedata' / 'excel' / 'audio_data.json'
        committed = json.loads((ROOT / 'data' / 'assets.json').read_text(encoding='utf8')).get('audio', {}).get('sfx', {})
        base_off = official_of(base_audio, tmp) if variants else {}
        base_banks = file_banks(base_audio, tmp) if variants else {}
        built = {}   # variant key → { units, off } (what a later variant of the same outfit is diffed against)

        def raw_names(audio):
            """safe path → raw path of every sound the table names (the unit table's paths are safe-named)."""
            out = {}
            for bank in audio.get('soundFXBanks') or []:
                for s in bank.get('sounds') or []:
                    r = rel_of(s.get('asset'))
                    if r:
                        out.setdefault(safe_path(r), r)
            return out

        def patch_of(v):
            """One variant → { units, official, named, pools, banks } with final URLs, or None when a sound it needs is
            not in this install."""
            audio = json.loads(Path(v['audioData']).read_text(encoding='utf8'))
            raws = raw_names(audio)
            banks_by_name = {x.get('name'): x for x in audio.get('soundFXBanks') or []}
            off = official_of(v['audioData'], tmp)
            fbanks = file_banks(v['audioData'], tmp)
            cid = v['char']
            # what this variant is laid over: the outfit's own hook when it has one, else the operator's tables
            under = built.get(v['skin']) if v.get('lang') and v.get('skin') else None
            base_units = under['units'] if under else (doc.get('base') or {}).get(cid) or {}
            base_chars = under['off']['chars'] if under else base_off.get('chars') or {}
            base_named = under['off']['named'] if under else base_off.get('named') or {}
            built[v['key']] = {'units': v.get('units') or {}, 'off': off}
            ok = [True]
            used = {}   # url → raw rel (the sounds this patch brings)

            def url_of(path):
                """A unit-table path (safe-named, .mp3) or an official URL → the final URL."""
                p = re.sub(r'\.mp3$', '', path[len(SFX_URL):] if path.startswith(SFX_URL) else path)
                rel = raws.get(p, p)
                u = b.sound(rel)
                if u is None:
                    ok[0] = False
                    return None
                used[u] = rel
                return u

            def is_sound(x):
                return isinstance(x, str) and x.endswith('.mp3')

            def urls(node):
                if isinstance(node, dict):
                    return {k: urls(x) for k, x in node.items()}
                if isinstance(node, list):
                    return [urls(x) for x in node]
                return url_of(node) if is_sound(node) else node

            units = diff(base_units, v.get('units') or {})
            if v.get('lang') and units:
                # a voiced bank is several takes (浊心斯卡蒂: two songs when deployed, four per skill): the unit table
                # names the first — every take of the bank it came from, drawn by the client (audio.js oneOf)
                takes = {}
                for _frm, to in v.get('renames') or []:
                    names = list(dict.fromkeys(rel_of(s.get('asset')) for s in (banks_by_name.get(_frm) or {}).get('sounds') or []
                                               if s.get('asset') and float(s.get('weight') or 0) > 0))
                    if len(names) > 1:
                        takes[safe_path(names[0]) + '.mp3'] = [safe_path(n) + '.mp3' for n in names]

                def widen(node):
                    if isinstance(node, dict):
                        return {k: widen(x) for k, x in node.items()}
                    return takes.get(node, node) if isinstance(node, str) else node
                units = widen(units)
            out = {}
            if units:
                out['units'] = urls(units)
            d = diff(base_chars.get(cid) or {}, (off.get('chars') or {}).get(cid) or {})
            if d:
                out['official'] = urls(d)
            d = diff(base_named, off.get('named') or {})
            if d:
                out['named'] = urls(d)
            # the pools the patched unit table names, where they differ from the committed ones (keys: path under sfx/)
            pools = {}
            for pid, params in (v.get('pools') or {}).items():
                was = (committed.get('pools') or {}).get(pid)
                if was == {**params, 'sounds': {safe_path(k): s for k, s in (params.get('sounds') or {}).items()}}:
                    continue
                sounds = {}
                for path, s in (params.get('sounds') or {}).items():
                    u = url_of(safe_path(path))
                    if u:
                        sounds[re.sub(r'^/assets/(?:local/)?audio/sfx/', '', u)] = s
                pools[pid] = {**params, 'sounds': sounds}
            if pools:
                out['pools'] = pools
            if not ok[0]:
                return None
            # the bank settings of the sounds this patch brings (the project's table has the shipped files' already)
            fb = {}
            for u, rel in used.items():
                key = SFX_URL + rel + '.mp3'
                rec = fbanks.get(key)
                if rec and (not u.startswith(SFX_URL) or base_banks.get(key) != rec):
                    fb[u] = rec
            if fb:
                out['banks'] = dict(sorted(fb.items()))
            return out

        skins_of = {cid: (c.get('skins') or {}) for cid, c in chars.items()}
        n_sfx = n_fx = 0
        for v in variants:
            cid, sid, dub = v['char'], v.get('skin'), v.get('lang')
            if dub and dub not in have_dubs:
                continue
            if dub and not b.clips.has_group(f"{DIR_OF[dub]}/{(v.get('voice') or '').lower()}"):
                continue
            p = patch_of(v)
            if p is None:
                log(f"  ! {v['key']}: a sound of it is not in this install — left out")
                continue
            if not dub:
                generic = {}
                for role, path in (v.get('generic') or {}).items():
                    generic[role] = b.sound(path) if path else None
                if generic:
                    p['generic'] = generic
                if p and sid in skins_of.get(cid, {}):
                    skins_of[cid][sid]['sfx'] = p
                    n_sfx += 1
            elif p:
                if sid:
                    if sid in skins_of.get(cid, {}):
                        skins_of[cid][sid].setdefault('voice', {'id': v['voice']}).setdefault('fx', {})[dub] = p
                        n_fx += 1
                else:
                    chars.setdefault(cid, {}).setdefault('voiceFx', {})[dub] = p
                    n_fx += 1

        # the outfits' own voice sets: the battle lines in every dub the install holds
        n_voice = 0
        voices = doc.get('voices') or {}
        for cid, skins in skins_of.items():
            for sid, rec in skins.items():
                vid = _voice_of(sid)
                if not vid or vid not in voices:
                    continue
                entry = rec.get('voice') if isinstance(rec.get('voice'), dict) else {'id': vid}
                for dub in have_dubs:
                    group = f'{DIR_OF[dub]}/{vid.lower()}'
                    if not b.clips.has_group(group):
                        continue
                    lines = {}
                    for slot, ids in voices[vid].items():
                        got = [u for u in (b.sound(f'{group}/{i.lower()}', line=True) for i in ids) if u]
                        if got:
                            lines[slot] = got[0] if len(got) == 1 else got
                    if lines:
                        entry[dub] = lines
                if any(d in entry for d in VOICE_DIRS.values()):
                    rec['voice'] = entry
                    n_voice += 1
                elif 'voice' in rec and not rec['voice'].get('fx'):
                    del rec['voice']
    gone = sorted(set(b.missing))
    log(f"outfit sounds / voices: {n_sfx} outfit(s) with their own sounds, {n_voice} with their own voice "
        f"({', '.join(have_dubs) or 'no voice pack installed'}), {n_fx} voiced-sound set(s); {b.files} file(s) written")
    if gone:
        log(f"  not in this install ({len(gone)}): " + ', '.join(gone[:8]) + (' …' if len(gone) > 8 else ''))
    return b.files


def keep(old_chars, chars):
    """An outfit re-extracted without its audio (no ffmpeg this time, a voice pack since removed) keeps what an earlier
    run recorded: the files are still there. `chars` is changed in place (before operators.merge_chars, which replaces
    an outfit's record whole)."""
    for cid, c in (chars or {}).items():
        was = ((old_chars or {}).get(cid) or {}).get('skins') or {}
        for sid, rec in (c.get('skins') or {}).items():
            prev = was.get(sid) or {}
            if 'sfx' in prev and 'sfx' not in rec:
                rec['sfx'] = prev['sfx']
            if isinstance(prev.get('voice'), dict):
                now = rec.get('voice') if isinstance(rec.get('voice'), dict) else {}
                fx = {**(prev['voice'].get('fx') or {}), **(now.get('fx') or {})}
                rec['voice'] = {**prev['voice'], **now, **({'fx': fx} if fx else {})}
    return chars


_LIST = None


def _voice_of(skin_id):
    """The outfit's own voice set (skin_list.json `voice`: skin_table voiceId, voiceType ALL), or None."""
    global _LIST
    if _LIST is None:
        doc = json.loads((HERE / 'skin_list.json').read_text(encoding='utf8'))
        _LIST = {s['id']: s.get('voice') for s in doc.get('skins') or []}
    return _LIST.get(skin_id)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--game', required=True, help='the game install (or its AB root)')
    ap.add_argument('--manifest', default=str(ROOT / 'data' / 'local-assets.json'))
    ap.add_argument('--out', default=str(ROOT / 'public' / 'assets' / 'local'))
    args = ap.parse_args(argv)
    from extract import resolve_game_dir
    ab_root = resolve_game_dir(args.game)
    path = Path(args.manifest)
    man = json.loads(path.read_text(encoding='utf8'))
    chars = man.setdefault('chars', {})
    build(ab_root, args.out, chars, print)
    tmp = path.with_name(path.name + '.part')
    # (the extractor's own format: extract.py main)
    tmp.write_text(json.dumps(man, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    os.replace(tmp, path)
    return 0


if __name__ == '__main__':
    sys.exit(main())
