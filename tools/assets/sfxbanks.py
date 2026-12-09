"""Official sound-bank playback settings per sound file → public/assets/audio/_banks.json.

  python3 tools/assets/sfxbanks.py <excel/audio_data.json>

audio_data.json soundFXBanks: every battle bank names its sounds (asset → file) with how the engine plays them:
maxSoundAllowed (copies of the bank at once; 0 = no limit), popOldest (a new copy stops the oldest instead of being
dropped), and per sound a pitch range (minPitch / maxPitch: a random pitch per play) and a start delay. The client
plays files, not banks, so the table is keyed by the file's URL (/assets/audio/sfx/<path>); a file used by several
banks takes the strictest limit among the operator / skill / projectile banks.
Out: { "<url>": [maxSoundAllowed, popOldest 0/1, minPitch, maxPitch, delay s] }
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'audio', '_banks.json')
UNIT = re.compile(r'^battle\.ON_\w+\.(char_|skchr_|projectile_chr_|token_|trap_|tkn)', re.I)


def path_of(asset):
    p = re.sub(r'^audio/sound_beta_2/', '', (asset or '').replace('\\', '/'), flags=re.I).lower()
    return '/assets/audio/sfx/' + (p if p.endswith('.mp3') else p + '.mp3') if p else None


def main(src):
    d = json.load(open(src, encoding='utf-8'))
    out = {}
    for b in d.get('soundFXBanks') or []:
        name = b.get('name') or ''
        unit = bool(UNIT.match(name))
        for s in b.get('sounds') or []:
            url = path_of(s.get('asset'))
            if not url:
                continue
            m = int(b.get('maxSoundAllowed') or 0)
            rec = [m, 1 if b.get('popOldest') else 0, round(float(s.get('minPitch', 1) or 1), 3),
                   round(float(s.get('maxPitch', 1) or 1), 3), round(float(s.get('delay', 0) or 0), 3), unit]
            old = out.get(url)
            # prefer a unit bank's settings; among those the strictest limit (0 = none)
            if old is None or (unit and not old[5]) or (unit == old[5] and m > 0 and (old[0] == 0 or m < old[0])):
                out[url] = rec
    res = {k: v[:5] for k, v in sorted(out.items())}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(res, open(OUT, 'w'), separators=(',', ':'))
    print(len(res), 'files;', sum(1 for v in res.values() if v[0] == 1), 'single-copy;',
          sum(1 for v in res.values() if v[2] != 1 or v[3] != 1), 'with a pitch range')


if __name__ == '__main__':
    main(sys.argv[1])
