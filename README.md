# Stronghold Protocol: Alliance

![version](https://img.shields.io/badge/version-EN%201.2-2ea44f)
![license](https://img.shields.io/badge/code%20license-GPL--3.0--or--later-blue)
![node](https://img.shields.io/badge/node-22%20%7C%2024-339933)

> [!NOTE]
> **About this fork:** this fork (its `main` branch; releases numbered EN 1.0, EN 1.1 …) is built on Stronghold Protocol v0.3.3 and  adds several changes to it. The goals are to 1) match the original game more closely: improved accuracy of game mechanics, improved visual and audio effects, extracted more outfits.
2) Optimize device resource usage to deliver smoother and crisper visuals: offloading non-critical tasks from the main CPU thread to worker threads and GPU.
3) GUI overhaul: removed redundant information, improved English translation accuracy, extracted more gui elements from the game
4) Improved bot competency (WIP).
5) Reduced reliance on server feedback for network instability.
Its own release notes are in [CHANGELOG.md](CHANGELOG.md). The rest of this page is the original project's English summary.

An **unofficial, non-commercial fan remake** of Arknights' seasonal auto-chess tower-defense mode *Stronghold Protocol: Alliance*, played in the browser: solo, or 1–4 player co-op (AI teammates can fill seats). Combat is simulated in each player's browser, so a low-power PC can host.

- **What you need:** [Node.js](https://nodejs.org/) 22 or 24, [Python](https://www.python.org/downloads/) 3.8 or newer, and an up-to-date **Arknights Global (English)** install on the same computer — start it once and let it download all of its resources. This fork ships no Arknights art: every picture, model, effect, sound, voice and font is extracted from your own install on the first start.
- **No Python yet?** On Windows the first start looks for Python in its usual folders even when it is not on PATH, and if there is none it offers to install Python 3.12 for you (through winget, for your user only).
- **Run:** download this fork — [Releases](../../releases/latest) → *Source code (zip)*, or `git clone` the `main` branch — and extract it. On Windows double-click `scripts\start-windows.bat` (macOS / Linux: `./scripts/start.sh`) and open <http://localhost:3000>. The first start installs what the game needs and extracts everything from Arknights (several GB; it takes a while, and an interrupted run continues where it stopped). The game does not start until that is done; if Arknights is installed somewhere unusual, start with `--game "<the Arknights install folder>"`. Only the computer that hosts needs Arknights: friends who join get everything from the host.
- **Voices:** the operators' voices come from your install too — Japanese and English by default, Chinese and Korean once you download them in Arknights' own settings. An operator Arknights Global has not released yet shows the game's own stand-in until it arrives there.
- **Language:** the interface text is English only in this fork (the original project also offers Chinese, 日本語, 한국어 and 繁體中文); game texts come from the official clients. Operator voices keep every language your Arknights install has, chosen in Settings.
- **Play with friends:** create a co-op room and share the 4-letter key or the `?room=KEY` link. On a LAN, use the address printed at start; otherwise use a virtual-LAN tool, a tunnel or a VPS — see [docs/DEPLOY.md](docs/DEPLOY.md).
- **Disclaimer:** not affiliated with or endorsed by Hypergryph or Yostar. All Arknights names, art, audio, text and data are © their respective owners and are **not** covered by this project's GPL licence. For study and personal non-commercial use only — no selling, paid distribution, paid servers or monetisation of any kind. Content will be removed on request of the rights holders. Provided "as is", without warranty.
- **License:** code GPL-3.0-or-later ([LICENSE](LICENSE)); game assets excluded.
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) (an English summary at its end); the code map is [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
