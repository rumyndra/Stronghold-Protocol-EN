// server/botNames.js — [CUSTOM 2026-11-27] (owner: "the player nickname length is limited to 12, so make the maximum width
// fit 12. Filter out ai rolls to only 12 character and below when adding or rolling ai") an AI teammate is named after an
// operator ("AI·<name>", the client shows the operator's name alone, in English: public/js/net.js localizeBotNames), so only
// operators whose ENGLISH name (data/i18n/en.json `names`) is at most NAME_MAX_LEN letters are rolled — the player list's
// name box is sized for 12 English letters.
// [CUSTOM 2026-11-27] (owner: "The fix about player list character length is completely wrong I assume you used Chinese
// character length instead of English letters") the game is English-only: the Chinese name and the other overlays no
// longer count; an operator with no English name falls back to the name as the data has it (what the client would show).
import { readFileSync } from 'node:fs';
import { NAME_MAX_LEN } from '../shared/constants.js';

const EN = new URL('../data/i18n/en.json', import.meta.url);
let english = null;
/** the English overlay's `names` map (read once; empty when the file is missing or broken) */
function englishNames() {
  if (english) return english;
  english = {};
  try {
    const j = JSON.parse(readFileSync(EN, 'utf8'));
    if (j && j.names && typeof j.names === 'object') english = j.names;
  } catch { /* no English overlay */ }
  return english;
}
const len = (s) => [...String(s)].length;
/**
 * Whether an operator's English name fits NAME_MAX_LEN letters. `name` is the data name (as data/chess.json has it,
 * no "AI·"), looked up in the English overlay.
 * @param {string} name @param {number} [max] @param {Record<string, string>} [names] English names (tests)
 */
export function botNameFits(name, max = NAME_MAX_LEN, names = englishNames()) {
  if (typeof name !== 'string' || !name) return false;
  const en = names && typeof names[name] === 'string' && names[name] ? names[name] : name;
  return len(en) <= max;
}
