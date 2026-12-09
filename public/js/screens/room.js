// Room screen (同盟等待室), laid out like the event's room: 4 tall seat cards (the 名片干员 portrait or the avatar frame,
// 创建者, the ready state at the bottom, the name plate under the card; an empty seat offers 邀请 — copies the key — and,
// to the host, 添加 AI 队友; the host's 移出 / 移除 AI 队友 at a card's top right), the top bar (leave, mode and ping, 统计 /
// 设置 / 玩法说明, 干员调配 and the 同盟密钥 with 复制 / the link), the bottom: the ready count and status line, the
// difficulty pill and ⚙ 同盟设置 (co-op; a timed solo's ⚙ is 模拟设置 and holds 「不限时」, DESIGN §35.23.10; the ⚙ sits where the event's pill has 快速搜寻 — matchmaking is dropped by the
// maintainer's PR #643 keep / drop list of 2026-10-15), and the big 开始模拟 / 准备就绪 button (its disabled reason in
// the project's Tooltip: hover, or a long press on touch; the status line says it too).
// Room settings: a co-op room is created at once from the lobby's 创建同盟 (the event's 联合模拟, research 06 §3.2; the
// maintainer's decision of 2026-10-21), so the difficulty is chosen here — the host's pill opens a drop-up menu of the
// version's difficulties (ui/pillMenu.js) [CUSTOM: the owner's request of 2026-11-20, in place of the 选择模拟协议 dialog
// and ⚙'s 模拟难度 row]; a pick sends room.setDifficulty at once (the server's rules: the other doctors have to ready
// again, a plugin mode the host chose is left). ⚙ 同盟设置 holds 「允许观战者接替 AI」 and 「AI 队友最后选择」. The other
// doctors (and spectators) read the host's choices — 由创建者选择 / 由创建者设置 — and a toast tells them when the host
// changed the difficulty [ASSUMED: a
// remake aid, since the change reset their ready state; how the event tells the others is not recorded].
//
// Start rule (server/lobby.js): room.start needs every *other* human connected and ready; the
// host's start counts as the host's ready. So 开始模拟 is enabled exactly then and sends room.start
// alone (no separate room.ready round trip that could leave the host "ready" after a failed start).
// Solo rooms show a single seat.
// Spectator seats (community report #26, a remake feature): a co-op room with spectators shows the 观战席 strip under
// the seats — names, offline marks, the host's ✕ (room.removeSpectator) — and a spectator's own view swaps the ready
// button for 观战中 and offers 入座 (room.join of the room) while a player seat is free.
// Plugins (DESIGN §32 P1a): the tag under the title — 「原版」 or 「插件 ×N」 — opens the 插件 panel (ui/pluginPanel.js:
// the host switches the room's plugins, everybody else reads them). With gameplay plugins (§32.6: a content set of its
// own — the tag reads 「非官方」 too) every seat shows whether its page has loaded and checked the room's content
// (seats[].content: 载入中 / 就绪 / 校验失败), 准备就绪 and 开始模拟 wait for it (the server refuses them before:
// CONTENT_NOT_READY), and a plugin mode the host chose shows beside the mode name in the top bar (the orange chip).
// 名片干员 (PR #643 split 6): a doctor's seat card shows an operator's portrait — the one the player picked (更换立绘 on
// one's own seat opens the picker: search, rarity, 默认; kept as a pref — ui/seatArt.js cardStore — and sent as
// room.card by ui/loadoutSync.js installCardSync, so the room sees it as seats[].card), else one of the 5★/6★ operators
// chosen by the player id (ui/seatArt.js), the same on every client. [ASSUMED] The pick made here and kept in this
// browser stands in for the event's account assistant (名片形象); [ASSUMED] the default by player id is a remake rule.
// Outfits (docs/SKINS.md; the maintainer's decision 4 of 2026-10-21): the portrait wears the player's outfit — one's own
// card this browser's choice at once, another doctor's the map that seat published (room.state seats[].skins) unless
// 「显示其他玩家的皮肤」 is off; an outfit this page's appearance plugins do not have draws the default art (ui/seatArt.js
// seatCardSkin). The picker is one's own picker, so its tiles wear one's own outfits too (like 干员调配's).
// Without the art pack the card keeps its avatar frame; a bot keeps its robot frame.
// Official versions (DESIGN §35.23, M1; versions.js): a room plays one version (room.state.version; absent = 第二期下半).
// Another version's name shows beside the mode in the top bar (ui/pluginTag.js VersionTag) and every page loads and checks
// its data like a gameplay plugin's content set (content.js) — the seat tags read 版本数据载入中 / 就绪 / 校验失败 and
// 准备就绪 / 开始模拟 wait for it (needsContent: gameplay plugins or another version; 非官方 stays the plugins' alone).
// The version pill beside the difficulty opens a drop-up menu of the versions the server offers (ui/pillMenu.js,
// [CUSTOM 2026-11-20] in place of the version dialog and ⚙'s 版本 row): the host's pick proposes the switch (room.proposeVersion: a lone human's room switches at once; otherwise the seated humans
// vote — ui/versionVote.js, the strip between the 观战席 and the footer); everybody else reads it (由创建者发起). It is off
// during a vote, with gameplay plugins on (they play 第二期下半 only) and offline. A switch is told to everybody (a toast,
// never on entering a room), and a room whose version is not this browser's lobby choice says that leaving restores it.
// Texts go through t() (docs/I18N.md).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { DIFFICULTY_NAMES, DIFFICULTY_COLORS, MAX_SEATS, MAX_SPECTATORS } from '../../../shared/constants.js';
import { BOT_STYLES, DEFAULT_BOT_STYLE } from '../../../shared/protocol.js';
import {
  html, Button, Icon, MicroLabel, PingPill, PlayersPill, AvatarFrame, DifficultyIcon, Tooltip, Spinner, confirmDialog, doctorNo, Modal,
  TextField,
} from '../ui/components.js';
import { toast, toastError } from '../ui/toasts.js';
import { TestMark } from '../ui/testConsole.js';
import { copyText } from '../ui/clipboard.js';
import { openStats } from './stats.js';
import { SettingsButton } from '../ui/settings.js';
import { LoadoutButton } from './loadout.js';
import { PluginTag, VersionTag, isModdedRoom } from '../ui/pluginTag.js';
import { VersionVote, versionVoteOf } from '../ui/versionVote.js';
import { PillMenu } from '../ui/pillMenu.js';
import { PlayerAvatar, AvatarPicker, NameCardPicker } from '../ui/playerAvatar.js';
import { avatarStore, AVATAR_KEY, setAvatar } from '../ui/avatarPick.js';
import { nameCardStore, NAMECARD_KEY, setNameCard, nameCardEntry, botNameCard } from '../ui/nameCardPick.js';
import { DEFAULT_VERSION, needsContent, offeredDifficulties, roomVersion, soloTimedOf, soloTimeMsgid, versionColor, versionLabel } from '../versions.js';
import { hasScriptConsent, rememberScriptConsent, pageVersion } from '../content.js';
import { net } from '../net.js';
import { store, useStore, shallowEqual, emptyMatch, isSpectating, savePref } from '../store.js';
import { data, useData, getConfig } from '../data.js';
import { chessAvatarUrl, chessPortraitUrl, chessArtUrl, chessArtLayout, chessDynArt } from '../ui/assetUrls.js';
import { DynArt } from '../ui/dynArt.js';
import { CARD_KEY, cardStore, setCard, cardOperators, cardContext, seatOperator, seatCardSkin, seatArtSrc } from '../ui/seatArt.js';
import { skinsStore, SKINS_KEY, ownerSkin } from '../ui/skins.js';
import { settingsStore } from '../ui/settingsStore.js';
import { difficultyInfo, LobbyFullscreenButton } from './lobby.js';
import { useRise } from '../ui/transitions.js';
import { t, tc, N_ } from '../../../shared/i18n.js';

/**
 * Seats padded to the room's capacity (co-op 4, solo 1), each null or a seat record.
 * @param {any} room room.state payload
 * @returns {(null | {seat:number, playerId:any, name:string, isBot:boolean, ready:boolean, connected:boolean})[]}
 */
export function normalizeSeats(room) {
  const cap = room?.mode === 'solo' ? 1 : MAX_SEATS;
  const src = Array.isArray(room?.seats) ? room.seats : [];
  const out = [];
  for (let i = 0; i < cap; i++) {
    const s = src[i];
    out.push(s && typeof s === 'object' ? { ...s, seat: Number.isInteger(s.seat) ? s.seat : i } : null);
  }
  return out;
}

/**
 * Derived room facts for the local player.
 * @param {any} room
 * @param {any} myId
 */
export function roomFacts(room, myId) {
  const seats = normalizeSeats(room);
  const occupied = seats.filter(Boolean);
  const humans = occupied.filter((s) => !s.isBot);
  const mine = occupied.find((s) => s.playerId === myId) || null;
  const isHost = room?.hostId != null && room.hostId === myId;
  const others = humans.filter((s) => s.playerId !== myId);
  // The host never readies: starting the match is the host's ready (server rule), so the count
  // treats the host as ready — "已就绪 0/1" next to "准许进入模拟" would contradict itself.
  const isReady = (s) => !!s.ready || s.playerId === room?.hostId;
  const readyHumans = humans.filter(isReady).length;
  const othersReady = others.every((s) => s.ready && s.connected !== false);
  // a room with gameplay plugins (DESIGN §32.6) or another official version (§35.23): every player's page has loaded and
  // checked its content (the host's too); `modded` (非官方) is the plugins' alone
  const modded = isModdedRoom(room);
  const loadsContent = needsContent(room);
  const contentReady = !loadsContent || humans.every((s) => s.content === 'ready');
  return {
    seats, occupied, humans, mine, isHost, readyHumans, isReady,
    emptySeats: seats.filter((s) => !s).length,
    canStart: isHost && othersReady && !!mine && contentReady && (!room?.content?.trusted || humans.every(s => room.content.trusted.consent[s.seat])),
    othersReady,
    modded,
    needsContent: loadsContent,
    // another official version (its seat tags and texts; a gameplay plugin room keeps the plugins' words)
    versionRoom: loadsContent && !modded,
    contentReady,
    myContent: loadsContent ? (mine?.content || 'loading') : 'ready',
    // spectator seats (never players: not in `humans`, never counted for ready / start)
    spectators: Array.isArray(room?.spectators) ? room.spectators.filter((s) => s && typeof s === 'object') : [],
    spectating: isSpectating(room, myId),
  };
}

/**
 * The co-op room option 「AI 队友最后选择」 (GitHub #338; room.setAiPicksLast, room.state.aiPicksLast): in the strategy and
 * 机变 drafts every human picks before the AI teammates. null in a solo room (no AI teammates); otherwise its state (off
 * when the server sends none) and whether this player may switch it — the host only, the others see it read-only.
 * @param {any} room room.state payload
 * @param {any} myId
 * @returns {{ on: boolean, editable: boolean } | null}
 */
export function aiLastOption(room, myId) {
  if (!room || room.mode === 'solo') return null;
  return { on: room.aiPicksLast === true, editable: room.hostId != null && room.hostId === myId };
}

/**
 * [CUSTOM 2026-12-04] (owner: "ai takeover difficulty will be able to be chosen in ai settings") the level a human seat
 * under AI 托管 plays (room.setAiTakeoverLevel, room.state.aiTakeoverLevel; every room): the host picks it before the
 * match, everybody else sees it.
 * @param {any} room room.state payload
 * @param {any} myId
 * @returns {{ level: string, editable: boolean } | null}
 */
export function aiLevelOption(room, myId) {
  if (!room) return null;
  return { level: BOT_STYLE_INFO[room.aiTakeoverLevel] ? room.aiTakeoverLevel : DEFAULT_BOT_STYLE,
    editable: room.hostId != null && room.hostId === myId && !room.inMatch };
}

/** Spectator handover is available only in original default-version co-op rooms, with a host opt-in. */
export function aiTakeoverOption(room, myId) {
  if (!room || room.mode === 'solo' || roomVersion(room) !== DEFAULT_VERSION || room.content?.vanilla === false) return null;
  return { on: room.aiTakeoverEnabled === true, editable: room.hostId != null && room.hostId === myId && !room.inMatch };
}

/**
 * The solo room option 「不限时」 (DESIGN §35.23.10; room.setSoloUnlimited). null unless the room is solo AND `timed`
 * is exactly true (a version whose solo is timed, and whose data is on screen). Off when room.state omits the key.
 * The host switches it; everybody else sees it read-only.
 * @param {any} room room.state payload
 * @param {any} myId
 * @param {boolean | null} timed soloTimedOf(config, room version)
 * @returns {{ on: boolean, editable: boolean } | null}
 */
export function soloUnlimitedOption(room, myId, timed) {
  if (!room || room.mode !== 'solo' || timed !== true) return null;
  return { on: room.soloUnlimited === true, editable: room.hostId != null && room.hostId === myId };
}

/**
 * An AI teammate's name split into its 「AI·」 prefix and the rest, for the plate (room.css hides the prefix on a phone:
 * the avatar's badge and the card's AI 队友 tag say it, and at 特大 the prefix left one character of the name,
 * 「AI·华…」). Null for a human seat and for a name that is only a number after the prefix (`AI·2`).
 * @param {{ isBot?: boolean, name?: string } | null | undefined} seat
 * @returns {[string, string] | null}
 */
export function botNameParts(seat) {
  const m = seat?.isBot ? /^(AI\s*·\s*)(\D.*)$/su.exec(seat.name || '') : null;
  return m ? [m[1], m[2]] : null;
}

/** Invite link for a room code (current page URL with ?room=CODE). */
export function inviteLink(code) {
  const loc = globalThis.location;
  const base = loc ? `${loc.origin}${loc.pathname}` : '';
  return `${base}?room=${encodeURIComponent(code)}`;
}

/**
 * Copy text to the clipboard (async API with a textarea fallback for insecure contexts). Moved to ui/clipboard.js so
 * 干员调配 can use it without importing this screen (which imports loadout.js): re-exported here for existing callers.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export { copyText };

/** A picker tile's avatar; the name's first character when the art pack has none or it fails to load. */
function CardThumb({ src, name }) {
  const [bad, setBad] = useState(false);
  return html`<span class="cardpick__img">${src && !bad
    ? html`<img src=${src} alt="" loading="lazy" decoding="async" draggable=${false} onError=${() => setBad(true)} />`
    : html`<span class="cardpick__glyph">${[...(name || '?')][0]}</span>`}</span>`;
}

/**
 * [CUSTOM 2026-11-23] (owner: "fix name overflow, use two rows for all names, no ...") a picker name that would take a third
 * line, or a word wider than its tile, is set smaller until it fits its two lines (a step of 4 % [ASSUMED], at most down to
 * 60 % [ASSUMED]); measured again when the tiles change, the grid resizes (a narrower phone, 文字大小) or Bender arrives (a
 * name measured in the fallback face before it, then drawn in Bender, ran past its lines).
 */
function useNamesFit(gridRef, shown) {
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const fit = () => {
      // (the text's own span is set smaller: the name's box keeps its two lines at the picker's size, so every tile stays
      // as tall as the others. Owner: "There's also a big delay when I open this" — every name reset first and all read in
      // one go (a single layout), only the few that run over then stepped down: a write and a read per name had laid the
      // whole grid out again for each of the hundred-odd names)
      const names = [...grid.querySelectorAll('.cardpick__name')].filter((n) => n.firstElementChild);
      if (!names.length) return;
      for (const n of names) if (n.firstElementChild.style.fontSize) n.firstElementChild.style.fontSize = '';
      const over = (n) => { const s = n.firstElementChild; return s.offsetHeight > n.clientHeight + 1 || s.scrollWidth > n.clientWidth + 1; };
      const bad = names.filter(over);
      if (!bad.length) return;
      const base = parseFloat(getComputedStyle(bad[0]).fontSize);
      for (const n of bad) {
        for (let k = 0.96; k >= 0.6 && over(n); k -= 0.04) n.firstElementChild.style.fontSize = `${(base * k).toFixed(2)}px`;
      }
    };
    fit();
    if (typeof ResizeObserver !== 'function') return undefined;
    let w = grid.clientWidth;
    const ro = new ResizeObserver(() => { if (grid.clientWidth !== w) { w = grid.clientWidth; fit(); } });
    ro.observe(grid);
    const again = () => { if (grid.isConnected) fit(); };
    document.fonts?.ready?.then(again);
    document.fonts?.load?.('300 1em Bender')?.then(again, () => {});
    return () => ro.disconnect();
  }, [shown.length, shown[0]?.charId]);
}

/**
 * 名片干员 picker (更换立绘 on one's own seat card): the operators a seat card can show (ui/seatArt.js cardOperators —
 * search by name, rarity tabs) and 随机 (a random one of them — [CUSTOM 2026-11-23] was 默认, no pick: the card shows the
 * operator chosen by the player id, which a card with no pick still does). Picking closes it;
 * the current choice takes the focus (no on-screen keyboard on a phone). A local picker: each tile wears this browser's
 * outfit for that operator (`localSkins`, docs/SKINS.md), as the card will.
 */
function CardPicker({ current, list, m, localSkins = {}, onPick, onClose }) {
  const gridRef = useRef(null);
  const [q, setQ] = useState('');
  const [star, setStar] = useState(0);
  const stars = useMemo(() => [...new Set(list.map((c) => c.rarity).filter((r) => r > 0))].sort((a, b) => b - a), [list]);
  const known = !!current && list.some((c) => c.charId === current);
  const needle = q.trim().toLowerCase();
  const shown = list.filter((c) => (!star || c.rarity === star)
    && (!needle || [c.name, c.appellation].some((v) => String(v || '').toLowerCase().includes(needle))));
  // [CUSTOM 2026-11-23] (owner: "rework this window. Increase the windows size to use more of screen, remove the redundant
  // assistant word, remove the star on each portrait, remove the once chosen blurb at bottom … make every operator the same
  // size card … use two rows for all names, no ...") the title alone, a wider box (css .cardpick: its height too), no
  // rarity badge on the tiles (the tabs still filter by it), no note under the grid; each name in its two lines
  useNamesFit(gridRef, shown);
  return html`<${Modal} open=${true} class="cardpick" title=${t('名片干员')} width="min(16rem, 96vw)"
      onClose=${onClose} actions=${html`<${Button} variant="ghost" onClick=${onClose}>${t('关闭')}<//>`}>
    <div class="cardpick__bar">
      <${TextField} class="cardpick__search" size="sm" icon="search" value=${q} onInput=${setQ} placeholder=${t('搜索干员')} />
      <div class="cardpick__stars" role="radiogroup" aria-label=${t('稀有度')}>
        ${[0, ...stars].map((v) => html`<button key=${v} type="button" role="radio" aria-checked=${star === v ? 'true' : 'false'}
          class=${star === v ? 'is-on' : ''} onClick=${() => setStar(v)}>${v ? html`<span class="num">${v}★</span>` : t('全部')}</button>`)}
      </div>
    </div>
    <div ref=${gridRef} class="cardpick__grid" data-testid="card-picker">
      ${/* [CUSTOM 2026-11-23] (owner: "for assistant, change default to random") 随机: a random operator of the list each tap (the
        rarity tab and the search narrow it), picked as any other — a card with no pick still shows the one its player id draws */ ''}
      <button type="button" class="cardpick__op cardpick__op--auto" data-char="" data-testid="card-pick-random" data-autofocus=${known ? undefined : ''} title=${t('随机选择一名干员')}
          onClick=${() => { const pool = (shown.length ? shown : list).filter((c) => c.charId !== current); if (pool.length) onPick(pool[Math.floor(Math.random() * pool.length)].charId); }}>
        <span class="cardpick__img"><${Icon} name="refresh" /></span><span class="cardpick__name"><span>${t('随机')}</span></span>
      </button>
      ${shown.map((c) => {
        const src = chessAvatarUrl(m, c, { skin: ownerSkin(c.charId, { localSkins }) });
        const on = known && c.charId === current;
        return html`<button key=${c.charId} type="button" class=${`cardpick__op r${c.rarity}${on ? ' is-on' : ''}`} aria-pressed=${on ? 'true' : 'false'}
            data-char=${c.charId} data-autofocus=${on ? '' : undefined} title=${c.name} onClick=${() => onPick(c.charId)}>
          <${CardThumb} src=${src} name=${c.name} />
          <span class="cardpick__name"><span>${c.name}</span></span>
        </button>`;
      })}
    </div>
    ${shown.length ? null : html`<p class="cardpick__empty">${t('没有符合条件的干员')}</p>`}
  <//>`;
}

/**
 * One seat: a tall card — the top strip (P#), the 名片干员 portrait (or the avatar frame: a bot, no art pack), 创建者, the
 * state at the bottom (准备中 / 待命中 / 已就绪 with its box) — and the name plate under it. The art's text sits in two
 * groups in flow, `.rseat__top` (the badge, 更换立绘, the tags) and `.rseat__low` (the operator's name, the state), so a
 * larger 文字大小 wraps and pushes them apart rather than drawing one over another (§35.18 review). One's own card offers 更换立绘
 * (`onPickCard`); the host gets 移出 / 移除 AI 队友 at the top right. An empty seat: 邀请 (copies the key) and, for the
 * host of a co-op room, 添加 AI 队友. `portrait` is the outfit's picture, `portraitDefault` the operator's default one
 * (given when an outfit is worn): a picture that fails to load gives way to the next, the last to the avatar frame.
 */
/**
 * [CUSTOM 2026-11-22] the game's own framing of an operator's full picture on the seat card: the illust prefab's
 * placement [x, y, w, h] (ui/assetUrls.js chessArtLayout) inside the card's frame (ui/autochess/[uc]autochessouter.ab
 * player_solt_item_room: art window group_char 232 × 458, _illustContainer at (0, −39) scaled 0.725) — room.css
 * .rseat__art img.is-placed reads these as UI units (the card's width = 232).
 */
const placeStyle = ([x, y, w]) => `--ix:${x};--iy:${y};--is:${w}`;

/**
 * [CUSTOM 2026-12-04] (owner: "three different choices for bots, recruit, tactician, strategist") the difficulty levels an AI
 * seat can play (shared/protocol.js BOT_STYLES; server/match/botStyles.js): the name on an AI teammate's card, the line
 * under it in the host's menu, and the room's AI 托管 level (RoomOptions).
 */
const BOT_STYLE_INFO = Object.freeze({
  recruit: { label: N_('新兵'), hint: N_('刚入门的博士：前期稳得住，中期起容易被敌人突破') },
  tactician: { label: N_('战术家'), hint: N_('稳健的博士：认得强力干员，精心布阵，少有漏怪') },
});

function SeatCard({ seat, index, room, facts, myId, busy, onAddBot, onRemoveBot, onRerollBot = null, onSetBotStyle = null, onKick, onInvite, portrait = null, portraitDefault = null, onPickCard = null, onPickAvatar = null, myAvatar = '', avatarFallback = null, fresh = false, art: fullArt = null, artWeb = null, artLayout = null, dynArt = null, nameCard = null, onPickNameCard = null }) {
  const [badArt, setBadArt] = useState([]);
  const coop = room.mode !== 'solo';
  // the 转场 flash: a seat that turns ready (or becomes the host's), and an AI teammate added while the room is open
  // (`fresh`: this card mounted after the room was already on screen)
  const flash = useRise(!!seat && (seat.ready || seat.isBot || seat.playerId === room.hostId), 700, fresh);
  if (!seat) {
    const canAdd = coop && facts.isHost;
    const invitable = coop && !facts.spectating;
    return html`<article class="seat seat--empty rseat rseat--empty" style=${`--i:${index}`}>
      <div class="rseat__art">
        ${invitable
          ? html`<button type="button" class="rseat__invite" onClick=${onInvite} title=${t('复制同盟密钥以邀请队友')}>
              <span class="rseat__plus" aria-hidden="true"></span><b>${t('邀请')}</b><small>${t('复制同盟密钥以邀请队友')}</small></button>`
          : html`<span class="rseat__wait"><small>${t('等待博士加入')}</small></span>`}
        ${canAdd ? html`<${Button} variant="secondary" size="sm" icon="robot" class="rseat__add" loading=${busy === 'add'} onClick=${onAddBot}>${t('添加 AI 队友')}<//>` : null}
        <span class="rseat__noinfo" aria-hidden="true">NOINFO</span>
      </div>
      <div class="rseat__plate rseat__plate--empty"><span class="seat__state t-dim">${t('空位')}</span></div>
    </article>`;
  }
  const consent = room.content?.trusted?.consent?.[seat.seat];
  const isMe = seat.playerId === myId;
  const isHostSeat = seat.playerId === room.hostId;
  const offline = seat.connected === false && !seat.isBot;
  // The host never needs to toggle ready: starting the match readies them (server rule).
  const state = offline ? 'offline' : seat.ready || seat.isBot ? 'ready' : isHostSeat ? 'host' : 'waiting';
  const lit = state === 'ready' || state === 'host';
  // [CUSTOM 2026-11-22] (owner: "our assistant banners are very pixelated compared to the game's") the operator's full
  // illustration (ui/assetUrls.js chessArtUrl — a worn outfit's own picture first; the install's full-size chararts
  // picture, then the manifest's 1024² copy) before the 180 × 360 half-body portrait, which stays the fallback
  const art = seatArtSrc([fullArt, artWeb, portrait, portraitDefault], badArt);
  const artFull = !!art && (art === fullArt || art === artWeb);
  const canPick = isMe && !seat.isBot && !!onPickCard;
  // an AI teammate's name without its 「AI·」 prefix on a phone (room.css; botNameParts)
  const botPrefix = botNameParts(seat);
  return html`<article class=${`seat rseat${isMe ? ' is-me' : ''}${isHostSeat ? ' is-host' : ''}${seat.isBot ? ' is-bot' : ''}${art ? ' has-art' : ''}${lit ? ' is-lit' : ''}${flash ? ' is-flash' : ''}${nameCard ? ' has-namecard' : ''} is-${state}`}
      style=${`--i:${index}`}>
    <div class="seat__art rseat__art">
      ${art
        ? html`<img key=${art} class=${`seat__portrait${artFull ? artLayout ? ' is-placed' : ' is-full' : ''}`} style=${artFull && artLayout ? placeStyle(artLayout) : null} src=${art} alt="" draggable=${false} onError=${() => setBadArt((b) => (b.includes(art) ? b : [...b, art]))} />`
        : html`<${AvatarFrame} size="xl" name=${seat.name} seat=${index} bot=${seat.isBot} self=${isMe} ready=${state === 'ready'} offline=${offline} />`}
      ${/* [CUSTOM 2026-11-28] the picture's animated illustration (ui/dynArt.js), framed as the picture is */ ''}
      ${artFull && artLayout && dynArt ? html`<${DynArt} key=${`dyn:${dynArt.dyn.skel}`} art=${dynArt} class="seat__dyn is-placed" style=${placeStyle(artLayout)} clip=".rseat__art" />` : null}
      ${/* [CUSTOM 2026-11-22] (owner: "have a bubble with a pencil symbol on the top right of the banner, it only shows up
        when its hovered over and stays invisible otherwise. do the same for portrait and assistant as well") the 更换
        buttons: a pencil at the top right of what it changes, shown while that is hovered (always on a touch screen) */ ''}
      ${canPick ? html`<button type="button" class="rseat__edit rseat__edit--art" data-testid="seat-card-pick" onClick=${onPickCard}
        title=${t('更换名片干员')} aria-label=${t('更换名片干员')}><${Icon} name="edit" /></button>` : null}
      ${/* [CUSTOM 2026-11-23] (owner: "make them same size as the pencil button, inside the assistant image. only appearing
        when the assistant image is hovered over, and only colored when button is hovered over … for remove button take out
        the ai and player icon, so its just a clean X") the host's 重新随机 / 移除 / 移出 at the art's top right */ ''}
      ${seat.isBot && facts.isHost && onRerollBot ? html`<button type="button" class="rseat__edit rseat__reroll" data-testid="bot-reroll" disabled=${busy === `rr${index}`}
        onClick=${() => onRerollBot(index)} title=${t('重新随机该 AI 队友')} aria-label=${t('重新随机该 AI 队友')}><${Icon} name="refresh" /></button>` : null}
      ${/* [CUSTOM 2026-12-04] the host's difficulty menu (a gear under 移除): 新兵 / 战术家 */ ''}
      ${seat.isBot && facts.isHost && onSetBotStyle && BOT_STYLE_INFO[seat.botStyle] ? html`<span class="rseat__stylebox">
        <${PillMenu} class="rseat__edit rseat__style" dir="down" menuClass="rseat__stylemenu" testid="bot-style" current=${seat.botStyle}
          disabled=${busy === `bs${index}`} title=${t('AI 难度')} label=${t('AI 难度')} onPick=${(id) => onSetBotStyle(index, id)}
          items=${BOT_STYLES.map((id) => ({ id, label: html`<b>${t(BOT_STYLE_INFO[id].label)}</b><small>${t(BOT_STYLE_INFO[id].hint)}</small>` }))}>
          <${Icon} name="gear" /><//></span>` : null}
      ${seat.isBot && facts.isHost ? html`<button type="button" class="rseat__edit rseat__kick" disabled=${busy === `rm${index}`} onClick=${() => onRemoveBot(index)}
        title=${t('移除该 AI 队友')} aria-label=${t('移除 AI 队友')}><${Icon} name="close" /></button>` : null}
      ${!seat.isBot && !isMe && facts.isHost ? html`<button type="button" class="rseat__edit rseat__kick" disabled=${busy === `kick${index}`}
        onClick=${() => onKick(index, seat.name, seat.playerId)} title=${t('将该博士移出同盟')} aria-label=${t('移出该博士')}><${Icon} name="close" /></button>` : null}
      <div class="rseat__top">
        ${isHostSeat ? html`<span class="rseat__host"><${Icon} name="crown" /><span>${t('创建者')}</span></span>` : null}
        ${seat.isBot ? html`<span class="rseat__bot"><${Icon} name="robot" /><span>${t('AI 队友')}</span></span>` : null}
        ${seat.isBot && BOT_STYLE_INFO[seat.botStyle] ? html`<span class="rseat__tag rseat__botstyle" data-style=${seat.botStyle} data-testid="bot-style-tag"
          title=${t(BOT_STYLE_INFO[seat.botStyle].hint)}>${t(BOT_STYLE_INFO[seat.botStyle].label)}</span>` : null}
        ${consent ? html`<span class="rseat__tag" data-testid="script-consented">${t('已同意')}</span>` : null}
        ${facts.needsContent && !seat.isBot ? html`<span class=${`rseat__tag seat__content is-${seat.content || 'loading'}`} data-testid="seat-content">
          ${facts.versionRoom
            ? seat.content === 'ready' ? t('版本数据就绪') : seat.content === 'failed' ? t('版本数据校验失败') : t('版本数据载入中')
            : seat.content === 'ready' ? t('插件内容就绪') : seat.content === 'failed' ? t('插件内容校验失败') : t('插件内容载入中')}
        </span>` : null}
      </div>
      ${offline ? html`<span class="rseat__lost"><${Icon} name="wifiOff" />${t('连接中断')}</span>` : null}
      <div class="rseat__low">
        <span class=${`rseat__state seat__state--${state}`}>
          <span class="rseat__box">${lit ? html`<${Icon} name="check" />` : null}</span>
          <span class="rseat__said">${state === 'ready' ? t('已就绪') : state === 'host' ? t('待命中') : state === 'offline' ? t('连接中断') : t('准备中')}</span>
        </span>
      </div>
    </div>
    ${/* [CUSTOM 2026-11-22] (owner: "this avatar and banner actually sits on top of the assistant banner") the name plate
      over the bottom of the art, its name card banner behind it (the game's AutoChessPlayerInfoCardView _shortNameCardImg) */ ''}
    <div class=${`rseat__plate${nameCard ? ' has-namecard' : ''}`}>
      ${nameCard ? html`<img class="rseat__namecard" src=${nameCard} alt="" aria-hidden="true" draggable=${false} />` : null}
      <${PlayerAvatar} size="sm" name=${seat.name} seat=${index} bot=${seat.isBot} self=${isMe} avatarId=${isMe ? myAvatar : seat.avatar || null} fallbackSrc=${avatarFallback} />
      ${canPick && onPickAvatar ? html`<button type="button" class="rseat__edit rseat__edit--portrait" data-testid="seat-avatar-pick" onClick=${onPickAvatar}
        title=${t('更换头像')} aria-label=${t('更换头像')}><${Icon} name="edit" /></button>` : null}
      ${canPick && onPickNameCard && nameCard ? html`<button type="button" class="rseat__edit rseat__edit--banner" data-testid="seat-namecard-pick" onClick=${onPickNameCard}
        title=${t('更换名片')} aria-label=${t('更换名片')}><${Icon} name="edit" /></button>` : null}
      <span class="rseat__who"><b class="seat__name">${botPrefix ? html`<span class="seat__name-pre">${botPrefix[0]}</span>${botPrefix[1]}` : seat.name || t('博士')}</b>${isMe ? html`<span class="sr-only">${t('你')}</span>` : null}</span>
      <small class="rseat__doc">${seat.isBot ? 'AUTONOMOUS UNIT' : `DOCTOR #${doctorNo(seat.playerId)}`}</small>
    </div>
  </article>`;
}

/** 观战席: the room's spectators (host: ✕ frees a seat), and 入座 for a spectator while a player seat is free. */
function SpectatorBar({ facts, myId, busy, onRemove, onSit }) {
  if (!facts.spectators.length) return null;
  return html`<section class="specbar" aria-label=${t('观战席')}>
    <span class="specbar__label"><${Icon} name="eye" />${t('观战席')}<b class="num">${facts.spectators.length}</b><span class="num t-dim">/${MAX_SPECTATORS}</span></span>
    ${facts.spectators.map((s) => html`<span key=${s.playerId} class=${`specbar__who${s.playerId === myId ? ' is-me' : ''}${s.connected === false ? ' is-offline' : ''}`}>
      ${s.connected === false ? html`<${Icon} name="wifiOff" />` : null}${s.name || t('博士')}${s.playerId === myId ? html`<span class="seat__you">${t('你')}</span>` : null}
      ${facts.isHost ? html`<${Button} variant="ghost" size="sm" square=${true} icon="close" loading=${busy === `rs${s.playerId}`}
        onClick=${() => onRemove(s.playerId)} aria-label=${t('移出观战者 {name}', { name: s.name || '' })} title=${t('移出该观战者')} />` : null}
    </span>`)}
    ${facts.spectating && facts.emptySeats > 0 ? html`<${Button} size="sm" icon="user" loading=${busy === 'sit'} onClick=${onSit}>${t('入座')}<//>` : null}
  </section>`;
}

/** The 「不限时」 switch (a timed solo): the host toggles it, everybody else sees its state. */
function SoloUnlimitedToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('关闭本局休整与机变的计时。官方为休整期每轮 300 秒、机变 150 秒。')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'} data-testid="room-solo-unlimited"
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('不限时')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** The 「AI 队友最后选择」 switch (co-op): the host toggles it, everybody else sees its state. */
function AiLastToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('策略与机变轮选时，所有博士先于 AI 队友选择')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'}
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('AI 队友最后选择')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** [CUSTOM 2026-12-04] 「AI 托管难度」: the level a human seat under AI 托管 plays — one button per level. */
function AiLevelPicker({ option, busy, onPick }) {
  if (!option) return null;
  return html`<div class="ailast ailevel">
    <${Tooltip} text=${t('博士开启 AI 托管或掉线时，AI 代为操作所用的难度')}><span class="ailevel__name">${t('AI 托管难度')}</span><//>
    ${BOT_STYLES.map((id) => html`<button type="button" role="radio" aria-checked=${option.level === id ? 'true' : 'false'} data-testid=${`room-ai-level-${id}`}
        class=${`dpick__opt ailast__opt${option.level === id ? ' is-active' : ''}`} disabled=${!option.editable || !!busy} title=${t(BOT_STYLE_INFO[id].hint)}
        onClick=${() => option.editable && option.level !== id && onPick(id)}>${t(BOT_STYLE_INFO[id].label)}</button>`)}
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

function AiTakeoverToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('默认关闭。开启后，观战者可在休整期经同房间真人投票接替 AI；继承记录不计个人统计或奖励。')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'} data-testid="room-ai-takeover"
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('允许观战者接替 AI')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/**
 * ⚙ of the bottom pill: 同盟设置 (co-op) — 「允许观战者接替 AI」 and 「AI 队友最后选择」 — or 模拟设置 (a timed solo). The
 * difficulty and the version are the pill's own menus [CUSTOM 2026-11-20: their rows here were redundant]. Closes on a
 * click outside it or Esc.
 */
function RoomOptions({ option, takeoverOption, onAiTakeover, soloOption = null, levelOption = null, onAiLevel, busy, onAiLast, onSoloUnlimited, onClose }) {
  const title = option ? t('同盟设置') : t('模拟设置');
  useEffect(() => {
    const away = (e) => { if (!e.target.closest?.('.rs-opts, .rs-pill__gear')) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('pointerdown', away);
    addEventListener('keydown', onKey);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', onKey); };
  }, []);
  return html`<div class="rs-opts" role="dialog" aria-label=${title}>
    <h4>${title}</h4>
    <${AiLevelPicker} option=${levelOption} busy=${busy} onPick=${onAiLevel} />
    <${AiTakeoverToggle} option=${takeoverOption} busy=${busy} onToggle=${onAiTakeover} />
    ${soloOption
      ? html`<${SoloUnlimitedToggle} option=${soloOption} busy=${busy} onToggle=${onSoloUnlimited} />`
      : option ? html`<${AiLastToggle} option=${option} busy=${busy} onToggle=${onAiLast} />` : null}
  </div>`;
}

/** A gear (the pill's ⚙, in the place of the event's 快速搜寻: matchmaking is dropped — the maintainer's PR #643 keep / drop list, 2026-10-15). */
function GearGlyph() {
  return html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L2 13.7v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" /></svg>`;
}

/**
 * The big button of the bottom right (开始模拟 / 准备就绪 / 已就绪 / 观战中), styled like 选择模拟协议's. A disabled reason goes in
 * the project's Tooltip around it (review of PR #813: a native title never shows on touch).
 */
function GoButton({ label, onClick, disabled, loading = false, ready = null, icon = null }) {
  return html`<button type="button" class=${`proto-start rs-go${ready ? ' is-ready' : ''}`} disabled=${disabled} onClick=${onClick}
      aria-busy=${loading ? 'true' : 'false'}>
    ${ready != null
      ? html`<span class="rs-go__box" aria-hidden="true">${ready ? html`<${Icon} name="check" />` : null}</span>`
      : icon
        // (a spectator's 观战中: its eye in the mark's place, so the label keeps the width — §35.18 review)
        ? html`<span class="rs-go__icon" aria-hidden="true"><${Icon} name=${icon} /></span>`
        : html`<span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>`}
    <span class="proto-start__label">${loading ? html`<${Spinner} size="sm" />` : null}${label}</span>
    <span class="proto-start__deco" aria-hidden="true"></span>
  </button>`;
}

/** How long a version proposal refused as too frequent (RATE) waits before it is sent once more [ASSUMED]. */
const PROPOSE_RETRY_MS = 1200;

/** Room screen component. */
export function RoomScreen() {
  const room = useStore((s) => s.room);
  const me = useStore((s) => s.me, shallowEqual);
  const conn = useStore((s) => s.connection, shallowEqual);
  const [busy, setBusy] = useState(null);
  const alive = useRef(true);
  const inFlight = useRef(false); // synchronous guard against double clicks (state updates are async)
  useEffect(() => () => { alive.current = false; }, []);
  // 名片干员: the operators a seat card can show and the default pool (ui/seatArt.js), one's own pick (a pref the sync
  // engine sends: ui/loadoutSync.js installCardSync), and the outfits the cards wear — this browser's choices and the
  // 「显示其他玩家的皮肤」 switch (docs/SKINS.md)
  useData('chess', 'assets', 'config');
  const chess = data.get('chess');
  const cardList = useMemo(() => cardOperators(data.list('chess')), [chess]);
  const cards = useMemo(() => cardContext(cardList), [cardList]);
  const myCard = useStore((s) => s[CARD_KEY], Object.is, cardStore);
  const localSkins = useStore((s) => s[SKINS_KEY], Object.is, skinsStore);
  const otherSkins = useStore((s) => s.otherSkins !== false, Object.is, settingsStore);
  const [picking, setPicking] = useState(false);
  // [CUSTOM 2026-11-20] 更换头像: the avatar picker, and this browser's pick (shown on one's own plate at once)
  const [avatarPicking, setAvatarPicking] = useState(false);
  const myAvatar = useStore((s) => s[AVATAR_KEY], Object.is, avatarStore);
  // [CUSTOM 2026-11-22] 名片 (ui/nameCardPick.js): one's banner behind the name plate
  const [nameCardPicking, setNameCardPicking] = useState(false);
  const myNameCard = useStore((s) => s[NAMECARD_KEY], Object.is, nameCardStore);
  useData('local');
  // the room whose seats are on screen: a seat card that mounts after its first render is new (an AI teammate added)
  const shownRoom = useRef('');
  useEffect(() => { shownRoom.current = room?.code || ''; });
  // 选择模拟协议 over the room — open, and the host's pick before 确认 (the others read it: the room's difficulty) — and
  // the ⚙ menu
  const [opts, setOpts] = useState(false);
  // the host's change of difficulty, told to the others (see the header); never on entering a room or switching rooms
  const seenDiff = useRef(room ? `${room.code}|${room.difficulty}` : '');
  useEffect(() => {
    if (!room) return;
    const key = `${room.code}|${room.difficulty}`;
    const before = seenDiff.current;
    seenDiff.current = key;
    if (!before || before === key || !before.startsWith(`${room.code}|`) || room.hostId === me.playerId) return;
    const name = DIFFICULTY_NAMES[room.difficulty] ? t(DIFFICULTY_NAMES[room.difficulty]) : room.difficulty;
    toast(t('创建者已将模拟难度改为「{name}」', { name }), 'info');
  }, [room?.code, room?.difficulty]);
  // official versions (DESIGN §35.23): the room's switch is told to everybody (the host's own page included — a vote's
  // result arrives later than the pick); never on entering a room or switching rooms
  const versions = useStore((s) => s.versions);
  const seenVersion = useRef(room ? `${room.code}|${roomVersion(room)}` : '');
  useEffect(() => {
    if (!room) return;
    const key = `${room.code}|${roomVersion(room)}`;
    const before = seenVersion.current;
    seenVersion.current = key;
    if (!before || before === key || !before.startsWith(`${room.code}|`)) return;
    toast(t('同盟已切换到「{version}」', { version: versionLabel(roomVersion(room)) }), 'success');
  }, [room?.code, room?.version]);
  // the room sees one's pick once the server has it (seats[].card): ui/loadoutSync.js installCardSync sends it after
  // every pick, welcome and content change and retries a RATE / TIMEOUT / OFFLINE refusal (review of PR #813)
  const pickCard = (charId) => { setCard(charId); setPicking(false); };

  if (!room) return null;
  const online = conn.status === 'online';
  const coop = room.mode !== 'solo';
  const facts = roomFacts(room, me.playerId);
  // [CUSTOM 2026-11-20] 默认 in the avatar picker previews what the plate shows with no avatar: the seat card operator's icon
  const myAvatarFallback = (() => {
    const mine = facts.seats.find((x) => x && x.playerId === me.playerId);
    const op = mine ? seatOperator(mine, cards, { myId: me.playerId, myCard }) : null;
    if (!op) return null;
    const skin = seatCardSkin(mine, op.chess.charId, { myId: me.playerId, localSkins, players: facts.occupied, otherSkins });
    return chessAvatarUrl(data.get('assets'), op.chess, { skin }) || chessAvatarUrl(data.get('assets'), op.chess);
  })();
  const myReady = !!facts.mine?.ready;
  const info = difficultyInfo(room.mode, room.difficulty);

  /** Runs one request at a time; resolves true once the server took it (false: not sent, or refused — toasted). */
  const run = async (kind, fn) => {
    if (inFlight.current) return false;
    if (!online) { toast(t('连接中断，请稍候重试'), 'warn'); return false; }
    inFlight.current = true;
    setBusy(kind);
    try { await fn(); return true; } catch (err) { toastError(err); return false; } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const toggleReady = () => run('ready', () => net.request('room.ready', { ready: !myReady }));
  const start = () => run('start', () => net.request('room.start', {}));
  const addBot = () => run('add', () => net.request('room.addBot', {}));
  const removeBot = (seat) => run(`rm${seat}`, () => net.request('room.removeBot', { seat }));
  // [CUSTOM 2026-11-20] another operator for an AI teammate (its name and seat card)
  const rerollBot = (seat) => run(`rr${seat}`, () => net.request('room.rerollBot', { seat }));
  // [CUSTOM 2026-12-03] an AI teammate's play style
  const setBotStyle = (seat, style) => run(`bs${seat}`, () => net.request('room.setBotStyle', { seat, style }));
  // the host removes a human before the match (community report #17): asked first; the player may join again. The
  // confirmed player's id goes along: if they left and someone else took the seat meanwhile, the server refuses it.
  const kick = async (seat, name, playerId) => {
    if (inFlight.current) return;
    const ok = await confirmDialog({ title: t('移出同盟'), text: t('确定将「{name}」移出同盟吗？对方可以凭同盟密钥重新加入。', { name: name || t('博士') }), okText: t('移出'), danger: true });
    if (ok) run(`kick${seat}`, () => net.request('room.kick', { seat, playerId }));
  };
  const setDifficulty = (difficulty) => run('diff', () => net.request('room.setDifficulty', { difficulty }));
  const setAiTakeover = (on) => run('aihandover', () => net.request('room.setAiTakeover', { on }));
  // [CUSTOM 2026-12-04] the level a human seat under AI 托管 plays
  const setAiLevel = (level) => run('ailevel', () => net.request('room.setAiTakeoverLevel', { level }));
  const setAiLast = (on) => run('ailast', () => net.request('room.setAiPicksLast', { on }));
  // the room is the authority; the lobby card reads the same pref the next time this browser creates a solo room
  const setSoloUnlimited = async (on) => {
    const sent = await run('solofree', () => net.request('room.setSoloUnlimited', { on }));
    if (sent) savePref('lobby.soloUnlimited', on === true);
  };
  // spectator seats: the host frees one; a spectator takes a free player seat with room.join of this room
  const removeSpectator = (playerId) => run(`rs${playerId}`, () => net.request('room.removeSpectator', { playerId }));
  const sit = () => run('sit', () => net.request('room.join', { code: room.code, ...(room.test ? { testAck: true } : {}) }));
  const leave = async () => {
    if (inFlight.current) return;
    const othersHere = facts.humans.some((s) => s.playerId !== me.playerId);
    if (facts.isHost && othersHere) {
      const ok = await confirmDialog({ title: t('离开同盟'), text: t('你是同盟的创建者，离开后创建者身份将移交或同盟解散。确定离开吗？'), okText: t('离开'), danger: true });
      if (!ok) return;
    }
    inFlight.current = true;
    setBusy('leave');
    try {
      await net.request('room.leave', {});
    } catch (err) {
      if (err?.code !== 'NOT_IN_ROOM') toastError(err);
    } finally {
      // Leaving locally is always safe: the server either confirmed or no longer has us in the room.
      store.set({ room: null, match: emptyMatch() });
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const statusLine = !online
    ? html`<span class="t-orange"><${Icon} name="wifiOff" />${t('连接中断，正在重连…')}</span>`
    : facts.spectating
      ? html`<span class="t-lo"><${Icon} name="eye" />${t('观战中 · 不占博士席位，模拟开始后可切换观看各位博士')}</span>`
    : !coop
      ? html`<span class="t-mint">${t('*模拟协议已就绪，准许进入模拟')}</span>`
    : facts.versionRoom && !facts.contentReady
      ? html`<span class="t-lo">${t('等待所有博士载入「{version}」的数据', { version: versionLabel(roomVersion(room)) })}</span>`
    : facts.needsContent && !facts.contentReady
      ? html`<span class="t-lo">${t('等待所有博士载入房间的插件内容')}</span>`
    : facts.isHost
      ? facts.canStart
        ? html`<span class="t-mint">${t('*同盟人数达标，准许进入模拟')}</span>`
        : html`<span class="t-lo">${t('等待所有博士准备就绪')}</span>`
      : myReady
        ? html`<span class="t-mint">${t('已就绪 · 等待创建者开始模拟')}</span>`
        : html`<span class="t-lo">${t('准备就绪后，创建者即可开始模拟')}</span>`;

  const copy = async (what) => {
    // the copied link carries an invitation line (#103): 「{name}邀请你加入卫戍协议：盟约【{difficulty}】」 — with the
    // version's name for another official version (DESIGN §35.23)
    const params = { name: me.name ?? '', difficulty: DIFFICULTY_NAMES[room.difficulty] ? t(DIFFICULTY_NAMES[room.difficulty]) : '' };
    const invite = roomVersion(room) !== DEFAULT_VERSION
      ? t('{name}邀请你加入卫戍协议：盟约·{version}【{difficulty}】', { ...params, version: versionLabel(roomVersion(room)) })
      : t('{name}邀请你加入卫戍协议：盟约【{difficulty}】', params);
    const ok = await copyText(what === 'code' ? room.code : `${inviteLink(room.code)} ${invite}`);
    if (ok) toast(what === 'code' ? t('已复制同盟密钥 {code}', { code: room.code }) : t('已复制邀请链接'), 'success');
    else toast(t('复制失败，请手动复制'), 'warn');
  };
  // the pill's difficulty menu [CUSTOM 2026-11-20: a drop-up in place of 选择模拟协议]: the host's pick is sent at once
  // (room.setDifficulty; picking leaves a plugin mode: server/lobby.js setDifficulty) and becomes the remembered
  // difficulty (`lobby.difficulty`, the one 创建同盟 and 独立模拟's 选择模拟协议 start from); the others read it
  const pluginMode = room.content?.modeId ? (room.content.modes || []).find((m) => m.id === room.content.modeId)?.name || room.content.modeId : null;
  const pickDifficulty = async (d) => {
    if (d === room.difficulty && !pluginMode) return;
    if (!(await setDifficulty(d))) return;
    savePref('lobby.difficulty', d);
    if (pluginMode) toast(t('已退出插件模式「{name}」', { name: pluginMode }), 'info');
  };
  // the difficulties the room's version offers (its config's modes, versions.js) — the page shows that version's data
  // once it is loaded; until then (or for a gameplay plugin room's own modes) all four
  const protoDifficulties = offeredDifficulties(pageVersion() === roomVersion(room) ? getConfig() : null, room.mode);
  const diffItems = protoDifficulties.map((d) => ({ id: d, label: DIFFICULTY_NAMES[d] ? t(DIFFICULTY_NAMES[d]) : d, color: DIFFICULTY_COLORS[d],
    icon: html`<${DifficultyIcon} difficulty=${d} />` }));
  const aiLast = aiLastOption(room, me.playerId);
  const aiLevel = aiLevelOption(room, me.playerId);
  const soloTimed = soloTimedOf(pageVersion() === roomVersion(room) ? getConfig() : null, roomVersion(room));
  const soloOpt = soloUnlimitedOption(room, me.playerId, soloTimed);
  const soloBrief = soloTimeMsgid('brief', { timed: soloTimed, unlimited: room.soloUnlimited === true });
  const modeName = coop ? t('同盟模拟') : t('独立模拟');
  // the room's version (DESIGN §35.23): the pill and ⚙'s row on a server that enables versions (or in a version room)
  const vote = versionVoteOf(room);
  const curVersion = roomVersion(room);
  const showVersion = Array.isArray(versions) || curVersion !== DEFAULT_VERSION;
  const versionWhy = !online ? t('连接中断，请稍候重试')
    : vote ? t('切换版本投票进行中，请等投票结束')
    : facts.modded ? t('请先关闭改变玩法的插件')
    : !Array.isArray(versions) || versions.length < 2 ? t('本服务器只启用了这一个版本') : null;
  const versionEditable = facts.isHost && !facts.spectating && !room.inMatch;
  // the room's version is not this browser's lobby choice: the banner says leaving restores it (on a short screen, where
  // the banner gives its room to the seats, the pill's tooltip says it)
  // [CUSTOM 2026-11-20] no banner (nor tooltip line) saying leaving restores the lobby version: the lobby has no version choice
  const bannerText = null;
  const versionCtl = showVersion ? {
    id: curVersion, editable: versionEditable, why: [versionEditable ? versionWhy : t('由创建者发起'), bannerText].filter(Boolean).join(' · ') || null,
    disabled: versionEditable ? !!versionWhy || !!busy : !Array.isArray(versions),
  } : null;
  const versionItems = (Array.isArray(versions) ? versions : [{ id: curVersion, roomModes: [room.mode] }]).map((v) => ({
    id: v.id, label: versionLabel(v.id), color: versionColor(v.id),
    disabled: Array.isArray(v.roomModes) && !v.roomModes.includes(room.mode), hint: Array.isArray(v.roomModes) && !v.roomModes.includes(room.mode) ? t('该版本不支持当前的模拟方式') : null,
  }));
  // (a switch makes every page send its settings again, which share the server's budget of heavy messages with
  // room.proposeVersion: a RATE right after one is tried once more a moment later; the server's own 5 s pause after a
  // declined or expired vote answers RATE again and is told)
  const proposeVersion = async (version) => {
    const send = () => net.request('room.proposeVersion', { version });
    const sent = await run('version', async () => {
      try { await send(); } catch (err) {
        if (err?.code !== 'RATE') throw err;
        await new Promise((r) => setTimeout(r, PROPOSE_RETRY_MS));
        await send();
      }
    });
  };

  return html`<div class=${`screen room-screen rs${coop ? '' : ' rs--solo'}`} style=${`--d-color:${DIFFICULTY_COLORS[room.difficulty] || 'var(--amber)'}; --n:${facts.seats.length}`}>
    <div class="rs__bg" aria-hidden="true"></div>
    <header class="topbar rs-top">
      <div class="topbar__left rs-top__left">
        <${Tooltip} text=${t('离开同盟')} placement="bottom">
          <button type="button" class="rs-exit" disabled=${busy === 'leave'} onClick=${leave} aria-label=${t('离开同盟')}><${Icon} name="exit" /></button>
        <//>
        <div class="rs-clock">
          <b>${modeName}${room.test ? html` <${TestMark} />` : null}<${VersionTag} room=${room} class="rs-clock__ver" />
            ${pluginMode ? html`<span class="rs-clock__sep"></span><span class="room-mode" data-testid="room-mode">${pluginMode}</span>` : null}</b>
          ${/* [CUSTOM 2026-11-22] (owner: "add online counter beside ping, remove the word current ping") */ ''}
          <span class="rs-clock__ping"><${PingPill} ms=${conn.ping} online=${online} /><${PlayersPill} n=${conn.players} online=${online} /></span>
        </div>
        <${PluginTag} room=${room} myId=${me.playerId} hideOriginal=${true} />
      </div>
      <div class="rs-top__right">
        <${LoadoutButton} from="room" size="md" class="hub-plate hub-plate--loadout rs-loadout room-loadout" label=${t('干员调配')} />
        ${coop ? html`<div class="rs-key">
          <span class="rs-key__k">${t('同盟密钥')}</span>
          <b class="rs-key__code num selectable" aria-label=${t('同盟密钥 {code}', { code: room.code })}>${room.code}</b>
          <button type="button" class="rs-key__copy" onClick=${() => copy('code')} title=${t('复制密钥')}>${t('复制')}</button>
          <button type="button" class="rs-key__link" onClick=${() => copy('link')} title=${t('复制链接')} aria-label=${t('复制链接')}><${Icon} name="link" /></button>
        </div>` : html`<div class="rs-key rs-key--solo"><${MicroLabel}>SINGLE OPERATOR<//><span>${t('仅限 1 名博士')}</span></div>`}
      </div>
    </header>

    <main class=${`seats rs-seats${coop ? '' : ' seats--solo'}`}>
      ${facts.seats.map((s, i) => {
        const op = seatOperator(s, cards, { myId: me.playerId, myCard });
        // the player's outfit for that operator (header "Outfits"); null = the default art
        const skin = op ? seatCardSkin(s, op.chess.charId, { myId: me.playerId, localSkins, players: facts.occupied, otherSkins }) : null;
        // [CUSTOM 2026-11-30] (owner: "for the team picking part, always use elite art") every seat card's picture is the
        // operator's elite one (golden: the <charId>_2 art / portraitE2), whatever its record's promotion — the default
        // outfit only (owner: "of course don't override outfits"): a worn outfit keeps its own picture
        // [CUSTOM 2026-11-23] (owner: "rerolling should have an animation similar to adding an ai") an AI teammate's card
        // keyed by its operator too: 重新随机 mounts a new card, which lands and flashes as an added one does — [CUSTOM
        // 2026-11-23] (owner: "when portrait assistant or banner is changed, play the join animation") a doctor's by its 名片干员,
        // avatar and banner: changing one lands the card again as joining does
        const mine = s && s.playerId === me.playerId;
        const look = !s ? '' : s.isBot ? `:${s.card || ''}:${s.roll ?? ''}` : `:${(mine ? myCard : s.card) || ''}:${(mine ? myAvatar : s.avatar) || ''}:${(mine ? myNameCard : s.nameCard) || ''}`;
        return html`<${SeatCard} key=${s ? `p${s.playerId}${look}` : `e${i}`} seat=${s} index=${i} room=${room} facts=${facts}
          myId=${me.playerId} busy=${busy} onAddBot=${addBot} onRemoveBot=${removeBot} onRerollBot=${rerollBot} onSetBotStyle=${setBotStyle} onKick=${kick} onInvite=${() => copy('code')}
          art=${op ? chessArtUrl(data.get('assets'), op.chess, { golden: !skin, skin, local: data.get('local') }) : null}
          artWeb=${op ? chessArtUrl(data.get('assets'), op.chess, { golden: !skin, skin, web: true }) : null}
          artLayout=${op ? chessArtLayout(data.get('assets'), op.chess, { golden: !skin, skin, local: data.get('local') }) : null}
          dynArt=${op ? chessDynArt(data.get('assets'), op.chess, { golden: !skin, skin, local: data.get('local') }) : null}
          nameCard=${s ? nameCardEntry(data.get('local'), s.isBot ? botNameCard(data.get('local'), s) : s.playerId === me.playerId ? myNameCard : s.nameCard || '')?.path || null : null}
          onPickNameCard=${() => setNameCardPicking(true)}
          portrait=${op ? chessPortraitUrl(data.get('assets'), skin ? op.chess : { ...op.chess, isGolden: true }, { skin }) : null}
          portraitDefault=${op && skin ? chessPortraitUrl(data.get('assets'), { ...op.chess, isGolden: true }) : null} onPickCard=${() => setPicking(true)}
          onPickAvatar=${() => setAvatarPicking(true)} myAvatar=${myAvatar}
          avatarFallback=${op ? chessAvatarUrl(data.get('assets'), op.chess, { skin }) || chessAvatarUrl(data.get('assets'), op.chess) : null}
          fresh=${shownRoom.current === room.code} />`;
      })}
      ${coop ? null : html`<aside class="solo-brief rs-brief brackets">
        <${MicroLabel} tone="mint">BRIEFING<//>
        <h2>${DIFFICULTY_NAMES[room.difficulty] ? t(DIFFICULTY_NAMES[room.difficulty]) : ''} <span class="num t-dim">${info.code}</span></h2>
        <p>${info.desc}</p>
        <ul>
          ${info.effects.map((e) => html`<li key=${e}>${e}</li>`)}
          <li>${t('共')} <b class="num">${info.rounds}</b> ${tc('rounds', '回合')}${info.hidden ? t('，满足条件时进入隐秘核心') : ''}</li>
          ${soloBrief ? html`<li>${t(soloBrief)}</li>` : null}
        </ul>
      </aside>`}
    </main>
    <${SpectatorBar} facts=${facts} myId=${me.playerId} busy=${busy} onRemove=${removeSpectator} onSit=${sit} />
    <${VersionVote} room=${room} />

    <footer class="room-bar rs-foot">
      ${/* [CUSTOM 2026-11-22] (owner: "move the three buttons of stats settings fullscreen to bottom left") 统计 / 设置 / 全屏
        (the lobby's fullscreen toggle — owner: "add the fullscreen button to this page") */ ''}
      <div class="rs-foot__left">
        <div class="rs-tools">
          <${Tooltip} text=${t('统计数据')} placement="top"><${Button} variant="secondary" size="sm" square=${true} icon="chart" class="stats-entry" onClick=${openStats} aria-label=${t('统计数据')} /><//>
          <${SettingsButton} class="room-settings" variant="secondary" square=${true} placement="top" />
          <${LobbyFullscreenButton} placement="top" />
        </div>
      </div>
      <div class="rs-foot__center">
        ${/* [CUSTOM 2026-11-22] (owner: "for the ready counter, wrap the person and n/n in a bubble … remove the text next to
          it … move it to beside the start simulation button") a team room's status line is gone but its connection warning */ ''}
        ${!coop || !online ? html`<p class="rs-hint"><span class="room-bar__status">${statusLine}</span></p>` : null}
        <div class="rs-pill">
          <${PillMenu} class="rs-pill__diff" testid="room-difficulty" items=${diffItems} current=${room.difficulty} onPick=${pickDifficulty}
            readOnly=${!facts.isHost} disabled=${facts.isHost && !!busy} title=${facts.isHost ? t('更改模拟难度') : t('由创建者选择')}
            ><${DifficultyIcon} difficulty=${room.difficulty} />${DIFFICULTY_NAMES[room.difficulty] ? t(DIFFICULTY_NAMES[room.difficulty]) : ''}<//>
          ${versionCtl ? html`<${Tooltip} text=${versionCtl.why} class="rs-pill__version"><${PillMenu} class="rs-pill__ver" testid="room-version"
            items=${versionItems} current=${curVersion} onPick=${proposeVersion} readOnly=${!versionCtl.editable} disabled=${versionCtl.disabled}
            color=${versionColor(curVersion)} label=${t('游戏版本：{name}', { name: versionLabel(curVersion) })} attrs=${{ 'data-version': curVersion }}
            ><${Icon} name="book" /><span class="rs-pill__vername">${versionLabel(curVersion)}</span><//><//>` : null}
          ${aiLast || soloOpt || aiLevel ? html`<button type="button" class=${`rs-pill__gear${opts ? ' is-on' : ''}`} onClick=${() => setOpts((v) => !v)} title=${aiLast ? t('同盟设置') : t('模拟设置')} aria-label=${aiLast ? t('同盟设置') : t('模拟设置')}
            aria-expanded=${opts ? 'true' : 'false'}>${/* [CUSTOM 2026-11-22] (owner: "change the gear at the bottom to the bot icon from add ai teammate") 同盟设置 is the AI teammates' settings; a solo room's 模拟设置 keeps the gear — [CUSTOM 2026-11-23] (owner: "for ai settings, make it the same style as the other two") a pill with its name, as the difficulty's and the version's */ ''}${aiLast ? html`<${Icon} name="robot" />` : html`<${GearGlyph} />`}<span class="rs-pill__gearname">${aiLast ? t('同盟设置') : t('模拟设置')}</span></button>` : null}
          ${opts && (aiLast || soloOpt || aiLevel) ? html`<${RoomOptions} takeoverOption=${aiTakeoverOption(room, me.playerId)} onAiTakeover=${setAiTakeover} option=${aiLast} soloOption=${soloOpt}
            levelOption=${aiLevel} onAiLevel=${setAiLevel} busy=${busy} onAiLast=${setAiLast}
            onSoloUnlimited=${setSoloUnlimited} onClose=${() => setOpts(false)} />` : null}
        </div>
      </div>
      <div class="room-bar__right rs-foot__right">
        ${/* [CUSTOM 2026-11-24] (owner: "change the small ready pill beside start simulation … to the ready style of the next
          page, confirm match info page. with large text numbers and large person icon") the briefing's 已就绪 block
          (screens/briefing.js .brief-ready: the count in large numbers over the bracketed person icons) */ ''}
        ${coop ? html`<div class=${`brief-ready rs-ready${facts.canStart && online ? ' is-go' : ''}`} data-testid="room-ready-count"
          aria-label=${`${t('已就绪')} ${facts.readyHumans}/${facts.humans.length}`}>
          <span class="brief-ready__txt">${t('已就绪')}<b class="num">${facts.readyHumans}</b><span class="num">/${facts.humans.length}</span></span>
          <span class="brief-ready__pips">${facts.humans.map((s) => html`<i key=${s.playerId} class=${[facts.isReady(s) && 'on', s.playerId === me.playerId && 'me'].filter(Boolean).join(' ')} title=${s.name}><${Icon} name="user" /></i>`)}</span>
        </div>` : null}
        ${facts.isHost
          ? html`<${Tooltip} text=${facts.canStart ? null : vote ? t('切换版本投票进行中，请等投票结束') : !facts.contentReady ? (facts.versionRoom ? t('仍有博士未载入「{version}」的数据', { version: versionLabel(curVersion) }) : t('仍有博士未载入房间的插件内容')) : t('仍有博士未准备就绪')}>
              <${GoButton} label=${t('开始模拟')} loading=${busy === 'start'} disabled=${!facts.canStart || !online || busy === 'start' || !!vote} onClick=${start} />
            <//>`
          : facts.spectating
            ? html`<${GoButton} label=${t('观战中')} icon="eye" disabled=${true} />`
          : html`<${Tooltip} text=${!myReady && facts.myContent !== 'ready' ? (facts.versionRoom ? t('「{version}」的数据载入并通过校验后才能准备', { version: versionLabel(curVersion) }) : t('房间的插件内容载入并通过校验后才能准备')) : null}>
              <${GoButton} label=${myReady ? t('已就绪') : t('准备就绪')} ready=${myReady} loading=${busy === 'ready'}
                disabled=${!online || !facts.mine || busy === 'ready' || (!myReady && facts.myContent !== 'ready')} onClick=${toggleReady} />
            <//>`}
      </div>
    </footer>
    ${nameCardPicking ? html`<${NameCardPicker} current=${myNameCard} onPick=${(id) => { setNameCard(id); setNameCardPicking(false); }} onClose=${() => setNameCardPicking(false)} />` : null}
    ${avatarPicking ? html`<${AvatarPicker} current=${myAvatar} defaultSrc=${myAvatarFallback} onPick=${(id) => { setAvatar(id); setAvatarPicking(false); }} onClose=${() => setAvatarPicking(false)} />` : null}
    ${picking ? html`<${CardPicker} current=${myCard} list=${cardList} m=${data.get('assets')} localSkins=${localSkins} onPick=${pickCard} onClose=${() => setPicking(false)} />` : null}
  </div>`;
}

/** Persistent across room/game routes, including spectators who never consent. */
export function TrustedNotice() {
  const state = useStore(s => s);
  const room = state.room, cs = room?.content?.cs, trusted = room?.content?.trusted;
  const seat = room?.seats?.find(s => s && s.playerId === state.me?.playerId);
  const [dismissed,setDismissed] = useState(null);
  const [busy,setBusy] = useState(false);
  const [review,setReview] = useState(false);
  const choose = async accept => {
    setBusy(true);
    try {
      if (seat) await net.request('room.consent',{cs,accept});
      rememberScriptConsent(cs,accept);
      setDismissed(cs); setReview(false);
      if (accept && trusted.plugins.some(p => p.permissions.includes('trusted.page'))) {
        const url = new URL(location.href); url.searchParams.set('cs',cs); url.searchParams.set('room',room.code);
        location.assign(url.href); return;
      }
      store.set({room:{...store.get().room}}); // wake the content loader after local persistence
    } catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (trusted && seat && hasScriptConsent(cs) && !trusted.consent?.[seat.seat] && !room.inMatch) {
      net.request('room.consent',{cs,accept:true}).catch(toastError);
    }
  },[cs,seat?.seat,!!trusted?.consent?.[seat?.seat]]);
  if (!trusted) return null;
  return html`<aside class="trusted-banner" data-testid="trusted-banner">
    <strong>${t('受信任插件')}</strong>
    <button onClick=${() => setReview(true)}>${t('查看风险与同意状态')}</button>
    <${Modal} open=${review || (dismissed !== cs && !hasScriptConsent(cs))} title=${t('受信任插件')} tone="red" closeOnBackdrop=${false}
      onClose=${() => room.inMatch ? setReview(false) : choose(false)} actions=${html`<${Button} disabled=${busy} onClick=${() => choose(false)} data-testid="script-decline">${t('拒绝')}<//>
        <${Button} disabled=${busy} onClick=${() => choose(true)} data-testid="script-accept">${t('同意运行')}<//>`}>
      <p>${t('它可以完全控制你的游戏页面')}</p>
      <p>${t('仅在你信任所有作者及以下代码时同意。换了内容组合需要重新同意。')}</p>
      <ul>${trusted.plugins.map(p => html`<li key=${p.id}><strong>${p.id} ${p.version}</strong>
        <p>${t('作者：{authors}',{authors:(p.authors || []).join(', ') || '—'})}</p>
        <p class="trusted-hash">SHA-256: ${p.hash}</p><p>${t('权限：{permissions}',{permissions:p.permissions.join(', ')})}</p></li>`)}</ul>
    <//>
  </aside>`;
}
