"""[CUSTOM] (user report 2026-10-25) Resolve the effects of the buffs a projectile puts on what it reaches (projmap.py
`endTpl`: buff template keys) from the game's buff templates (config/buff_template_holder.ab, as dumped to JSON): the
effect keys their CreateEffect actions name → `endTplFx`. 荒芜拉普兰德's S3 drone: whitw2_s3_p[create_projectile] plays
whitw2_skill_03_token_hit_01 on its target as it reaches it.

  python3 tools/ofx/projbuffs.py <_proj_all.json> <buff templates .json> [public/assets/ofx/_proj.json]
    the table is updated in place; with the third argument the installed table gets the new fields of its entries
"""
import sys, json

src, tpl = sys.argv[1], sys.argv[2]
P = json.load(open(src))
T = {x['templateKey']: x for x in json.load(open(tpl)) if isinstance(x, dict) and x.get('templateKey')}


def created(node, out):
    if isinstance(node, dict):
        if str(node.get('$type', '')).endswith('+CreateEffect') and node.get('_effectKey'):
            k = node['_effectKey'].lower()
            if k not in out:
                out.append(k)
        for v in node.values():
            created(v, out)
    elif isinstance(node, list):
        for v in node:
            created(v, out)


for rec in P.values():
    fx = []
    for k in rec.get('endTpl') or []:
        t = T.get(k)
        for it in ((t or {}).get('eventToActions') or {}).get('_items') or []:
            try:
                created(json.loads(it['value']['SerializedState']), fx)
            except Exception:
                pass
    if fx:
        rec['endTplFx'] = fx
json.dump(P, open(src, 'w'), separators=(',', ':'), sort_keys=True)
if len(sys.argv) > 3:
    cur = json.load(open(sys.argv[3]))
    n = 0
    for k, v in cur.items():
        for f in ('hitGroups', 'hitGroup0', 'endFx', 'endTplFx', 'traceFx'):
            if f in P.get(k, {}):
                if v.get(f) != P[k][f]:
                    v[f] = P[k][f]; n += 1
    json.dump(cur, open(sys.argv[3], 'w'), separators=(',', ':'), sort_keys=True)
    print('installed table: fields set', n)
print('projectiles with template effects', sum(1 for r in P.values() if r.get('endTplFx')))
