# Merge of upstream v0.3.3 into our line (2026-10-27 … 30)

Upstream v0.2.3 → v0.3.3 (1 265 commits) merged into our v0.2.3-based line. Where both sides changed the same thing, ours
was kept; where upstream fixed the same problem in a way that does not contradict ours, upstream's was taken.

## Kept ours (upstream re-implemented the same feature differently)

- **Official battle effects:** render/ofx (OfxBattle) stays the effects renderer. Upstream's render/vfx system (OfficialFx /
  FxWiring, data/local-fx.json) is in the tree but not wired; its plugin flipbooks (vfx/pluginPlayer.js) are. The
  设置「官方特效」 setting turns render/ofx on (any tier) or off.
- **Operator sound banks:** the manifest's official pools (#680) play where the manifest names one; our _banks.json /
  _unitsfx.json tables (attack / hit / swing / projectile banks, SFX_FIX) cover the rest. MAX_VOICES stays 32. The 46 enemy
  impacts from their projectile's bank got pool records of their own (custom.* in data/assets.json).
- **重装 trigger rule:** every TANK-class MANUAL skill on the TAKE_DAMAGE row casts with an enemy in range
  (officialUnitBuilder.js resolveTrigger; data/chess.json and data/versions/act2autochess-v2_1/chess.json carry it).
- **驭械术师:** upstream's attached-funnel model (the drone hits are additions on the caster's attack) with our extras:
  荒芜拉普兰德 S3 `noDrone` (her own hit only while the drones are out), the `drone` tag (the client's drone hit sound).
- **'dmg' event:** upstream's 5th 'r' (official red number) stays where upstream has it; our fields follow: 6th the hitter,
  7th 1 splash victim / 2 no ability hit, 8th 'd' a drone hit (trailing nulls dropped: four elements when none is there).
- **Skill stances** (spine.js withStances) and our official skill → clip mapping in data/assets.json; four upstream
  render tests written for upstream's role shapes are skipped with a note.
- **Asset cache:** a plain /assets/ (and /media/) URL revalidates every load (dev rewrites); content-hashed URLs are
  upstream's immutable ones.
- **Battle-start deployment:** one unit per 0.2 s; the studio bench and the stat preview deploy all at once.

## Combined

- **Scene lighting:** upstream's shader (the client's StandardRealtimeShadow program) with our SCENE_BRIGHTNESS (2.8)
  as a multiplier on its linear output — the base changed, so the value may need re-tuning by eye.
- **射击台 platforms:** upstream's official model trap_1106_achplat when mesh/trap_110 is extracted locally; without it,
  our copied high-ground block on an official scene.
- **Attack clips:** upstream's #506 (one clip per attack) replaces our looping attack rhythm; our disengage stays.

## Known test failures

- golden / versions-golden digests: our rules (deployment pacing, 重装 rule, …) change the deterministic outcomes.
- detmath "implementation-approximated Math function", engine-requests "redeploy { tile }": failing before the merge.
