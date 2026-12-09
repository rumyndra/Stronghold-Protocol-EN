// 时装 (outfits, docs/SKINS.md) — what an outfit brings to the ear, under the worn one in the outfit drawer of 干员调配's
// detailed information menu (screens/loadoutDetail.js).
//
// [CUSTOM 2026-11-28] (owner: "remove the skin section and use the majority of the screen estate for the full art of the
// outfit … the art can be clicked on which swaps the detailed info for a outfit drawer"; "remove the loadout leftovers")
// the 皮肤 section of the former list view's detail and of the 自选编队 picker (SkinSection, its tiles and its enlarged
// preview) is gone: a look is worn from the detailed information menu's outfit drawer and the cards' outfit switch
// (screens/loadoutDetail.js), which keep the section's display rule — GLOBAL (ui/skins.js hasAnySkinChoices): no
// operator with a wearable outfit, no drawer and no switch anywhere; one, and every operator gets its looks (its own
// first). The rows are ui/skins.js availableSkins (the composed asset manifest).

import { html } from './components.js';
import { t } from '../../../shared/i18n.js';

/** [CUSTOM 2026-11-28] The dubs' own names (as ui/operatorVoice.js shows them). */
const DUB_NAMES = { cn: '中文', jp: '日本語', en: 'English', kr: '한국어' }; // i18n-ignore

/**
 * [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany the outfits") what an outfit brings
 * to the ear, under the worn one in the outfit drawer: its own voice set (and the dubs this server has of it — the local manifest's
 * `skins[id].voice`, tools/local-extract/skin_audio.py) with 试听语音 playing one of its lines, its own sounds
 * (`skins[id].sfx`). Nothing for an outfit that sounds like its operator.
 * @param {{ voiced?: string[]|null, sounds?: boolean, onVoice?: (() => void)|null }} props
 */
export function SkinAudio({ voiced = null, sounds = false, onVoice = null }) {
  const dubs = Array.isArray(voiced) ? voiced : [];
  if (!dubs.length && !sounds) return null;
  return html`<div class="lo-skin-audio">
    ${dubs.length ? html`<span data-skin-voice>${t('专属语音')}${' · '}${dubs.map((d) => DUB_NAMES[d] || d).join(' / ')}</span>` : null}
    ${sounds ? html`<span data-skin-sfx>${t('专属音效')}</span>` : null}
    ${dubs.length && onVoice ? html`<button type="button" class="lo-voice__preview" onClick=${onVoice}>${t('试听语音')}</button>` : null}
  </div>`;
}
