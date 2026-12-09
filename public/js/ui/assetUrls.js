// Asset URL resolution against data/assets.json (docs/ASSETS.md). Pure: every function takes the
// manifest object (or null) and returns a URL string or null — callers draw their own fallback
// (glyph, CSS shape) when null. Only URLs present in the manifest are ever returned, so the client
// never requests files the asset pipeline did not produce (no 404 noise in the console).

const str = (v) => (typeof v === 'string' && v ? v : null);
const obj = (v) => (v && typeof v === 'object' ? v : null);

/** Skin pictures belong to the effective operator, never the original chess of a stand-in / DIY slot. */
function skinPicture(m, chess, skinId, field) {
  if (!skinId) return null;
  const id = chess?.charId || str(chess?.assets?.[field])?.replace(/_[12]$/, '');
  const skin = m?.chars?.[id]?.skins?.[skinId];
  const elite = chess?.isGolden || /_2$/.test(chess?.assets?.[field] || '');
  return str(elite && skin?.[`${field}E2`]) || str(skin?.[field]) || (field === 'portrait' ? str(skin?.illust) : null);
}

/** @param {any} m manifest @param {string} key 'group/key' */
export function uiUrl(m, key) {
  return str(obj(obj(m)?.ui)?.[key]);
}

/**
 * Operator avatar for a chess record (golden → E2 art when present).
 * @param {any} m manifest
 * @param {any} chess chess.json record (or { assets: { avatar } })
 */
export function chessAvatarUrl(m, chess, { skin = null } = {}) {
  const picture = skinPicture(m, chess, skin, 'avatar');
  if (picture) return picture;
  const chars = obj(obj(m)?.chars);
  const id = str(chess?.assets?.avatar) || str(chess?.charId);
  if (!chars || !id) return null;
  if (id.endsWith('_2') && !chars[id]) {
    const base = chars[id.slice(0, -2)];
    return str(base?.avatarE2) || str(base?.avatar);
  }
  // A golden piece whose avatar id is the character key uses that entry's E2 art when it has one.
  // Official ids are `charId` or `charId_2` (the suffix branch above). Model and voice have no E2
  // field on the character entry: the composed `spine` / `voice` id is already the form's.
  const entry = chars[id];
  if (entry && chess?.isGolden && str(entry.avatarE2)) return str(entry.avatarE2);
  return str(entry?.avatar) || (chess?.charId ? str(chars[chess.charId]?.avatar) : null);
}

/**
 * Half-body portrait (180×360) for a chess record (golden → E2 portrait when present).
 * @param {any} m
 * @param {any} chess
 */
export function chessPortraitUrl(m, chess, { skin = null } = {}) {
  const picture = skinPicture(m, chess, skin, 'portrait');
  if (picture) return picture;
  const chars = obj(obj(m)?.chars);
  const id = str(chess?.assets?.portrait);
  if (!chars) return null;
  if (id) {
    // A golden piece whose portrait id is the character key uses portraitE2 when the entry has one.
    // An entry with only `portrait` (a custom golden URL included) keeps that URL. Official ids are
    // `charId_1` / `charId_2` and are not character keys, so they stay on the suffix branches below.
    if (chars[id]) return (chess?.isGolden ? str(chars[id].portraitE2) : null) || str(chars[id].portrait);
    if (id.endsWith('_2')) {
      const base = chars[id.slice(0, -2)];
      if (base) return str(base.portraitE2) || str(base.portrait);
    }
    if (id.endsWith('_1')) {
      const base = chars[id.slice(0, -2)];
      if (base) return str(base.portrait);
    }
  }
  const byChar = chess?.charId ? chars[chess.charId] : null;
  if (!byChar) return null;
  return (chess?.isGolden ? str(byChar.portraitE2) : null) || str(byChar.portrait);
}

/**
 * [CUSTOM] (owner's report 2026-11-25: "the game's using the elite art for the cards, and we use non elite") whether the
 * full-size art is the operator's elite one (`<charId>_2`): a golden piece, or a record at 精英二 (status.phase 2) — the
 * game's default outfit follows the promotion (char#2 from 精英二 on; its recording: 空弦 chess_char_3_21_a, phase 2
 * level 1, shows her 精英二 picture).
 */
export function eliteArt(chess, golden = false) {
  return !!golden || !!chess?.isGolden || (Number(chess?.status?.phase) || 0) >= 2;
}

/**
 * Full-size operator art (the game's chararts `<charId>_1` / `_2` illustration, 1024² WebP — the side banner of the
 * operator card, ui/detailPanel.js OperatorBanner): manifest `chars[charId].art` / `artE2` (E2 for a golden piece).
 * A worn skin's own picture (`illust`, else its portrait) comes first. Null when the manifest has none (operators the
 * EN client ships no chararts for): the caller shows the half-body portrait.
 * [CUSTOM 2026-11-22] (owner: "the assistant banners still look kind of blurry … i suspect low quality source") with
 * `local` (data/local-assets.json), the install's own full-size picture comes before the manifest's 1024² copy:
 * group char/art `<charId>_1` / `_2` (tools/local-extract/chararts.py — 1304² to 2048², its [alpha] mask applied);
 * `web: true` skips it (the next picture to try when the local file fails to load).
 * @param {any} m manifest @param {any} chess the effective record (a stand-in's for a 补位 chess)
 * @param {{ golden?: boolean, skin?: string|null, local?: any, web?: boolean }} [o]
 */
export function chessArtUrl(m, chess, { golden = false, skin = null, local = null, web = false } = {}) {
  const chars = obj(obj(m)?.chars);
  const id = str(chess?.charId) || str(chess?.assets?.portrait)?.replace(/_[12]$/, '');
  if (!id) return null;
  const elite = eliteArt(chess, golden);
  const sk = skin && chars ? obj(obj(chars[id]?.skins)?.[skin]) : null;
  if (sk) {
    const own = str(sk.illust) || str(elite && sk.portraitE2) || str(sk.portrait);
    if (own) return own;
  }
  const g = !web ? obj(obj(obj(local)?.groups)?.['char/art']) : null;
  if (g) {
    const hit = (elite ? str(obj(g[`${id}_2`])?.path) : null) || str(obj(g[`${id}_1`])?.path);
    if (hit) return hit;
  }
  if (!chars) return null;
  const e = chars[id];
  return (elite ? str(e?.artE2) : null) || str(e?.art);
}

/**
 * [CUSTOM 2026-11-22] (owner: "does the game have a custom setting for each art, for a specific zoom and specific
 * location" → yes) the placement of the full-size picture chessArtUrl returns, in the game's UI units: the illust
 * prefab's RectTransform [x, y, w, h] (anchoredPosition, sizeDelta — data/local-assets.json char/art `ui`,
 * tools/local-extract/chararts.py). Null for a worn outfit's own picture or without the local manifest (the caller keeps
 * its own framing). The manifest's 1024² copy is the same square picture, so the placement fits it too.
 * @param {any} m manifest @param {any} chess @param {{ golden?: boolean, skin?: string|null, local?: any }} [o]
 * @returns {number[]|null}
 */
export function chessArtLayout(m, chess, { golden = false, skin = null, local = null, battle = false } = {}) {
  const id = str(chess?.charId) || str(chess?.assets?.portrait)?.replace(/_[12]$/, '');
  if (!id) return null;
  const elite = eliteArt(chess, golden);
  const sk = skin ? obj(obj(obj(obj(m)?.chars)?.[id]?.skins)?.[skin]) : null;
  const four = (v) => (Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) ? v : null);
  if (sk && (str(sk.illust) || str(elite && sk.portraitE2) || str(sk.portrait))) {
    // [CUSTOM 2026-11-28] (owner: "update all reference points to that skins (like a position it uses for operator card is
    // an example)") an official outfit's own placement — its illust prefab's RectTransform (`art.ui`) and ILLUST_OFFSET /
    // ILLUST_SIZE (`art.battle`), tools/local-extract/skins.py; a plugin's outfit (no `art`) keeps the caller's framing
    const a = str(sk.illust) ? obj(sk.art) : null;
    return a ? (battle && four(a.battle)) || four(a.ui) : null;
  }
  const g = obj(obj(obj(local)?.groups)?.['char/art']);
  if (!g) return null;
  // [CUSTOM 2026-11-25] `battle`: the battle operator card's placement — the prefab's ILLUST_OFFSET / ILLUST_SIZE
  // (tools/local-extract/chararts.py `battle`) where it has them, which UICharacterInfoPanel._LoadIllust writes over the
  // RectTransform; a prefab without them (空弦's) keeps its RectTransform (`ui`)
  const pick = (k) => (battle && four(obj(g[k])?.battle)) || four(obj(g[k])?.ui);
  return (elite ? pick(`${id}_2`) : null) || pick(`${id}_1`);
}

/**
 * [CUSTOM 2026-11-28] (owner: "there are live 2d skins as well, i want those as well") the animated illustration of the
 * full-size picture chessArtUrl returns, or null: a worn outfit's (`skins[<skin>].dyn`), else — for the 精英二 picture —
 * the operator's own (`chars[<charId>].dynE2`). `ui`: that still picture's DEFAULT placement (the outfit's `art.ui`, the
 * install's char/art `<charId>_2`), which the animation's own placement is relative to (render/dynIllust.js dynBox) —
 * whatever placement the caller frames the still picture with.
 * @param {any} m manifest @param {any} chess @param {{ golden?: boolean, skin?: string|null, local?: any }} [o]
 * @returns {{ dyn: any, ui: number[] }|null}
 */
export function chessDynArt(m, chess, { golden = false, skin = null, local = null } = {}) {
  const id = str(chess?.charId) || str(chess?.assets?.portrait)?.replace(/_[12]$/, '');
  const ch = id ? obj(obj(obj(m)?.chars)?.[id]) : null;
  if (!ch) return null;
  const four = (v) => (Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) ? v : null);
  const ok = (d) => (obj(d) && str(d.skel) && d.camera > 0 ? d : null);
  const sk = skin ? obj(obj(ch.skins)?.[skin]) : null;
  if (sk) {
    // (an outfit without an animation of its own never plays the operator's: the picture shown is the outfit's)
    const d = str(sk.illust) ? ok(sk.dyn) : null, ui = four(obj(sk.art)?.ui);
    return d && ui ? { dyn: d, ui } : null;
  }
  if (!eliteArt(chess, golden)) return null;
  const d = ok(ch.dynE2), ui = four(obj(obj(obj(obj(local)?.groups)?.['char/art'])?.[`${id}_2`])?.ui);
  return d && ui ? { dyn: d, ui } : null;
}

/** Skill icon of a chess record (manifest `skills[iconId]`, else the empty skill sprite). */
export function skillIconUrl(m, chess) {
  const skills = obj(obj(m)?.skills);
  const id = str(chess?.assets?.skillIcon) || str(chess?.skill?.iconId) || str(chess?.skill?.skillId);
  if (skills && id && skills[id]) return str(skills[id]);
  const byId = obj(obj(m)?.skillsById);
  const alt = byId && chess?.skill?.skillId ? byId[chess.skill.skillId] : null;
  if (skills && alt && skills[alt]) return str(skills[alt]);
  return uiUrl(m, 'skillIcon/empty');
}

/**
 * Skill icon of one skill record (DESIGN §16 `skills[]`: iconId / skillId), else the empty skill sprite — or null with
 * `{ empty: false }` (the asset manifest only carries the default skills' icons: callers then draw a lettered S1–S3
 * tile instead of a blank square).
 */
export function skillRecordIconUrl(m, skill, { empty = true } = {}) {
  const skills = obj(obj(m)?.skills);
  for (const id of [str(skill?.iconId), str(skill?.skillId)]) if (skills && id && skills[id]) return str(skills[id]);
  const byId = obj(obj(m)?.skillsById);
  const alt = byId && skill?.skillId ? byId[skill.skillId] : null;
  if (skills && alt && skills[alt]) return str(skills[alt]);
  return empty ? uiUrl(m, 'skillIcon/empty') : null;
}

const PROF_KEY = {
  PIONEER: 'pioneer', WARRIOR: 'warrior', TANK: 'tank', SNIPER: 'sniper', CASTER: 'caster', MEDIC: 'medic',
  SUPPORT: 'support', SPECIAL: 'special',
};

/** Profession icon (small white glyph). */
export function profIconUrl(m, profession) {
  const k = PROF_KEY[String(profession || '').toUpperCase()];
  return k ? str(obj(obj(obj(m)?.prof)?.icon)?.[k]) : null;
}

/**
 * The class glyph of a shop card's name row (manifest `prof.battlecard`: a dark glyph on a white plate, drawn as a white
 * glyph by game-shop.css — invert + screen). [CUSTOM] (owner's report 2026-11-10 "the class icon beside operator name is
 * non visible, and theres some chinese character beside the icon"): prof.icon is a wide 近卫 / GUARD name plate, not a
 * glyph; the recording's card shows this sword / staff glyph alone.
 */
export function profCardGlyphUrl(m, profession) {
  const k = PROF_KEY[String(profession || '').toUpperCase()];
  return k ? str(obj(obj(obj(m)?.prof)?.battlecard)?.[k]) : null;
}

/**
 * The big icon of a shop card (ui `garrisonTypeIcon/icon_*`): the type of the operator's own effect (特质, garrisons.json
 * `eventTypeIcon` — icon_battle 作战能力 crossed swords, icon_gold 整备能力 three diamonds, icon_bond 持续/单次叠加
 * linked rings, icon_support 特异化), each with its text strip below. [CUSTOM] (owner's report 2026-11-10 "in the game it
 * doesn't display the alliance but it's something else … a rhodes island symbol sometimes, or a two sword icon, or a 3
 * diamond icon, all of them have a line at the bottom"). Null without such an effect.
 */
export function garrisonTypeIconUrl(m, garrison) {
  const k = garrison && typeof garrison.eventTypeIcon === 'string' ? garrison.eventTypeIcon : '';
  return /^icon_[a-z]+$/.test(k) ? uiUrl(m, `garrisonTypeIcon/${k}`) : null;
}

/** Square profession glyph (manifest `prof.large`: a black glyph on white, drawn as a white one by loadout.css). */
export function profGlyphUrl(m, profession) {
  const v = obj(obj(obj(m)?.prof)?.large)?.[String(profession || '').toLowerCase()];
  return str(v);
}

/** Sub-profession icon from a chess record (`assets.subProfIcon` = 'sub_<id>_icon'). */
export function subProfIconUrl(m, chess) {
  const sub = obj(obj(obj(m)?.prof)?.sub);
  if (!sub) return null;
  const raw = str(chess?.assets?.subProfIcon);
  const id = raw ? raw.replace(/^sub_/, '').replace(/_icon$/, '') : str(chess?.subProfessionId);
  return id ? str(sub[id]) : null;
}

/** Bond glyph (white; tint in CSS). */
export function bondIconUrl(m, bondId) {
  return bondId ? str(obj(obj(m)?.bonds)?.[bondId]) : null;
}

/** Band (strategy) icon. */
export function bandIconUrl(m, bandId) {
  return bandId ? str(obj(obj(m)?.bands)?.[bandId]) : null;
}

/** Item icon for an items.json record (by trapId / iconId) or a raw trap id. */
export function itemIconUrl(m, item) {
  const items = obj(obj(m)?.items);
  if (!items) return null;
  if (typeof item === 'string') return str(items[item]);
  return str(items[item?.iconId]) || str(items[item?.trapId]);
}

/** Enemy icon (manifest keeps fallbacks resolved). */
export function enemyIconUrl(m, enemyKey) {
  const e = enemyKey ? obj(obj(obj(m)?.enemies)?.[enemyKey]) : null;
  if (e?.icon) return str(e.icon);
  // `_2` / `_3` variants fall back to their base enemy
  const base = typeof enemyKey === 'string' ? enemyKey.replace(/_\d+$/, '') : null;
  return base && base !== enemyKey ? str(obj(obj(obj(m)?.enemies)?.[base])?.icon) : null;
}

/** Token avatar, falling back to its owner operator's avatar — [CUSTOM 2026-12-03] (owner: "do summons have an icon or
 *  portrait … yan's protection from 6 alliance") and, for a summon that is an enemy model with no owner (【炎】's 炎佑,
 *  enemy_9012_acloon), its enemy icon. */
export function tokenAvatarUrl(m, tokenId) {
  const tokens = obj(obj(m)?.tokens);
  const t = tokenId ? obj(tokens?.[tokenId]) : null;
  if (t?.avatar) return str(t.avatar);
  if (t?.owner) return str(obj(obj(obj(m)?.chars)?.[t.owner])?.avatar);
  return String(tokenId ?? '').startsWith('enemy_') ? enemyIconUrl(m, tokenId) : null;
}

/** [CUSTOM 2026-12-03] Whether a summon has a picture of its own — its token avatar, or (an enemy-model summon with no
 *  owner: 【炎】's 炎佑) its enemy icon — rather than its owner operator's avatar standing in (tokenAvatarUrl). */
export function tokenHasOwnArt(m, tokenId) {
  const t = tokenId ? obj(obj(obj(m)?.tokens)?.[tokenId]) : null;
  if (t?.avatar) return true;
  return !t?.owner && String(tokenId ?? '').startsWith('enemy_') && !!enemyIconUrl(m, tokenId);
}

/** Faction (特训敌人 type) icon: `enemyTypeIcon/<icon>`. */
export function factionIconUrl(m, iconId) {
  return iconId ? uiUrl(m, `enemyTypeIcon/${iconId}`) : null;
}

/** Title (评语) icon: `titleIcon/<picId>`. */
export function titleIconUrl(m, picId) {
  return picId ? uiUrl(m, `titleIcon/${picId}`) : null;
}

/** Greek type letters of some modules (ISW-α, …) → the Latin letter of the client's icon file names (isw-a). */
const GREEK = { 'α': 'a', 'β': 'b', 'γ': 'g', 'δ': 'd', 'Δ': 'd' };
/** Lower-cased key → path index of a local `groups.module` object (built once per manifest object). */
const moduleIconIndex = new WeakMap();

/**
 * Official module (uniequip) TYPE icon from the local-client art (DESIGN §13 / §16): `data/local-assets.json`
 * `groups.module[<type>]`, matched case-insensitively against the module's typeName ('MAR-X' → key 'mar-x', 'PRI-X' →
 * key 'PRI-X' — the client's file names are mixed case). null when the manifest, the group or the entry is missing
 * (callers draw the lettered tile / type text instead).
 * @param {any} local the local-art manifest (`data.get('local')`) or null
 * @param {string} typeName e.g. 'MAR-X'
 */
export function moduleTypeIconUrl(local, typeName) {
  const g = obj(obj(obj(local)?.groups)?.module);
  const t = str(typeName)?.trim();
  if (!g || !t) return null;
  const exact = str(obj(g[t])?.path);
  if (exact) return exact;
  let idx = moduleIconIndex.get(g);
  if (!idx) {
    idx = new Map();
    for (const [k, v] of Object.entries(g)) {
      const p = str(obj(v)?.path);
      if (p && !idx.has(k.toLowerCase())) idx.set(k.toLowerCase(), p);
    }
    moduleIconIndex.set(g, idx);
  }
  const key = t.replace(/[αβγδΔ]/g, (c) => GREEK[c]).toLowerCase();
  return idx.get(key) || null;
}

/**
 * Icon for an m.private.effects entry: { iconKind: 'band'|'choice'|'team'|'item'|'garrison', iconId }.
 * @param {any} m
 * @param {{ iconKind?: string, iconId?: string }} eff
 */
export function effectIconUrl(m, eff) {
  const kind = eff?.iconKind;
  const id = str(eff?.iconId);
  if (kind === 'band') return bandIconUrl(m, id) || (id && id.startsWith('icon_') ? bandIconUrl(m, `band_${id.slice(5)}`) : null);
  if (kind === 'item') return itemIconUrl(m, id);
  if (kind === 'garrison') return uiUrl(m, `garrisonTypeIcon/${id || 's_icon_bond'}`) || uiUrl(m, 'garrisonTypeIcon/s_icon_bond');
  if (kind === 'team') return uiUrl(m, `buffIcon/${id && id.startsWith('icon_') ? id : 'icon_team_buff'}`);
  if (kind === 'choice') return uiUrl(m, `buffIcon/${id && id.startsWith('icon_') ? id : 'icon_player_buff'}`);
  return id ? uiUrl(m, `buffIcon/${id}`) : null;
}
