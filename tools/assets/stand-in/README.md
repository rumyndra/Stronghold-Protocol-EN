# Stand-in files (an exception)

[CUSTOM 2026-12-14] (owner: "for the sounds that the pc install cannot find, keep the sound effect in the .zip. write a
comment or something that its an exception, and will be in the project until the real sound is found")

Everything else the game shows or plays is extracted from your own Arknights Global (English) install. These few files
are not in the English client (checked 2026-12-14 against its full file index and by comparing every sound effect it
has), so they ship with the project instead. `tools/fetch-assets.mjs` (standInFiles) copies each one to the same path
under `public/assets/` when the extraction did not write it. **Each one leaves this folder once the English client has
the real file.**

| File | Used for | Note |
| --- | --- | --- |
| `audio/sfx/general/g_ui/g_ui_rtargetrefresh.mp3` | the shop's refresh button | may only be downloaded while the event runs |
| `audio/sfx/general/g_ui/g_ui_scwarning.mp3` | an action the server refused | |
| `audio/sfx/general/g_ui/g_ui_btn_u.mp3` | back / close buttons | |
| `audio/sfx/general/g_ui/g_ui_confirm_h.mp3` | confirm buttons | |
