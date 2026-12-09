// [CUSTOM 2026-12-05] (owner: "in search bar, special characters that do not match normal english letters cannot be
// found, like aegir. make it so that special characters are searchable through their common english letter") A search
// text folded to plain letters, both the query and what it is matched against: lower case, accents and other marks
// taken off (é → e, ö → o, ñ → n: Unicode NFKD, then the combining marks dropped), and the letters with no such split
// written the English way (æ → ae, ø → o, œ → oe, ß → ss, þ → th, ð / đ → d, ł → l, ı → i). Han and kana are left as
// they are; a text with Hangul skips the NFKD step (it would split the syllables into jamo).

const LETTERS = { 'æ': 'ae', 'ø': 'o', 'œ': 'oe', 'ß': 'ss', 'þ': 'th', 'ð': 'd', 'đ': 'd', 'ł': 'l', 'ı': 'i', 'ŋ': 'ng', 'ħ': 'h', 'ŧ': 't' };
const SPECIAL = /[æøœßþðđłıŋħŧ]/g;
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

/** `s` folded for a search (see above). */
export function foldSearch(s) {
  const low = String(s ?? '').toLowerCase();
  // (Hangul: NFKD would split the syllables into jamo, and a query typed as syllables would no longer match)
  if (HANGUL.test(low)) return low.replace(SPECIAL, (c) => LETTERS[c]);
  return low.normalize('NFKD').replace(/\p{M}+/gu, '').replace(SPECIAL, (c) => LETTERS[c]);
}
