<div align="center">

# 🀄 TAIWAN MAHJONG AGENT

**An autopilot for mahjong. It plays by looking at the screen.**

Pick a game, pick an account, press Start. It finds a table, reads the tiles and plays. When an account runs out of coins, it moves on to the next one.

<img alt="use: academic research only" src="https://img.shields.io/badge/use-academic%20research%20only-c0392b">
<img alt="version: 0.1.0" src="https://img.shields.io/badge/version-0.1.0-1f6feb">
<img alt="tests: 1500+ passing" src="https://img.shields.io/badge/tests-1500%2B%20passing-2ea043">
<img alt="dependencies: 0" src="https://img.shields.io/badge/dependencies-0-2ea043">
<img alt="Node.js: 22+" src="https://img.shields.io/badge/Node.js-22%2B-5fa04e?logo=nodedotjs&logoColor=white">
<img alt="JavaScript: ES Modules" src="https://img.shields.io/badge/JavaScript-ES%20Modules-b8960c?logo=javascript&logoColor=white">
<img alt="platform: Windows" src="https://img.shields.io/badge/platform-Windows-0078d4">
<img alt="Taiwanese mahjong: 16 tiles" src="https://img.shields.io/badge/Taiwanese%20mahjong-16%20tiles-b8433a">
<img alt="Japanese mahjong: practice table" src="https://img.shields.io/badge/Japanese%20mahjong-practice%20table-2f7fd0">
<img alt="menu: 中文 · English · 日本語" src="https://img.shields.io/badge/menu-%E4%B8%AD%E6%96%87%20%C2%B7%20English%20%C2%B7%20%E6%97%A5%E6%9C%AC%E8%AA%9E-8250df">

[中文](README.md) ｜ **English**

<img src="docs/media/jade-plays.gif" width="860" alt="Concept animation: Jade, the thousand-hand mahjong master, playing tiles in a seamless loop">

<sub>Concept animation: Jade, the thousand-hand mahjong master, plays tiles in a seamless loop.</sub>

</div>

> [!IMPORTANT]
> **For academic research only. Never use this for real-money gambling.**
> This project studies computer vision, decision making and mahjong strategy. Do not use it in any game played for money or anything of value.
> Many online games forbid automated play. Check the terms of service and your local laws first. You are responsible for any consequences, including account suspension.

## Why it exists

| 👁️ It only looks | 🧠 Strategy backed by data | 🔌 Easy to extend |
| --- | --- | --- |
| It reads the screen and presses buttons, as a person does. It does not modify the game or intercept traffic, and it cannot see other players' tiles. If the picture is unclear, it waits. | Every strategy change replays the same deals, old against new, for thousands of hands. Only real improvements ship, and failed experiments are published too. | The controller knows nothing about any particular site. Supporting another game means adding one folder. The strategy and the controller stay the same. |

## Pick and play

<img src="docs/images/menu-en.webp" width="860" alt="The menu: choose a game, an account and the stakes, then press Start">

- **Accounts belong to each game.** Save several per game and sign in to each one once. The agent never touches or stores your passwords.
- **Out of coins? Next account.** It marks the account as finished for today, closes the window and carries on with the next one. When every account is out, it returns to the menu.
- **Go big or stay small.** It picks a table that fits your coins, and picks again after every match.
- **Works behind other windows.** The game window can be fully covered, and your mouse stays yours.
- **It never spends money.** Top-up and purchase buttons are always left alone.
- **Three languages.** The menu speaks 中文, English and 日本語.

### Supported games

| Game | Status |
| --- | --- |
| Gamesofa 神來也 (Taiwanese 16-tile) | ✅ Auto-play |
| Practice sandbox (Taiwanese 16-tile) | ✅ Auto-play, or play it yourself |
| Star31 明星三缺一 (Taiwanese) | 🔜 Up next |
| Mahjong Soul, Tenhou, Riichi City, SEGA MJ, Mahjong Fight Club | 📋 In the menu, no auto-play yet |

## Get started

You need Windows, Chrome and [Node.js](https://nodejs.org/) 22 or later. There are no other dependencies, so no `npm install`.

```powershell
git clone https://github.com/jaylooloomi/taiwan-mahjong-agent.git
cd taiwan-mahjong-agent
node scripts/open.js
```

Choose a game and press Start. Sign in yourself the first time, and the agent takes it from there.

To see its advice without letting it click:

```powershell
node scripts/open.js godcome --watch
```

To stop it:

```powershell
node scripts/live.js --site godcome --stop
```

The [full guide](docs/screen-assist.md) covers every option (in Chinese).

## How well it plays

We ran five public Taiwanese mahjong bots in the sandbox on the same deals. **None of them beat it.** Four of them played 20,000 hands per table. The fifth was already clearly behind in the 1,200-hand first round.

| Strategy | Points per hand | Win rate | Deal-in rate |
| --- | --- | --- | --- |
| **TAIWAN MAHJONG AGENT (standard)** | **+4.3 ± 1.1** | 23.82% | 13.06% |
| mAIjong, rule-based | +1.7 ± 2.0 | 22.70% | 14.61% |
| taiwan-mahjong-ai, neural network with guard rails | −0.4 ± 1.9 | 23.35% | 12.65% |
| mahjong-ai, rules and neural network | −0.5 ± 1.8 | 23.79% | 18.84% |
| MeowCaTS, tree search (one-tenth sampling) | −3.3 ± 2.1 | 22.96% | 19.16% |

<sub>One player against three speed-only bots, base 100 and 50 per tai. ± is one standard error. The other bots were tuned for their own rules, so this result holds only for this sandbox. Full results for all five projects are in [docs/strength.md](docs/strength.md) (in Chinese).</sub>

Win rates are close. Against most of these bots the main difference is **dealing in**, which means discarding the tile someone else wins on. The agent estimates when to push and when to fold. Every experiment, including the failures, is in the [research log](docs/bot-research.md) (in Chinese).

## Play it yourself

Double-click `index.html` to play Taiwanese 16-tile mahjong, or `riichi.html` for four-player Japanese riichi mahjong. No installation and no internet connection needed. The riichi table lets you choose how the opponents play and can suggest your next move.

| | |
|---|---|
| ![The table after the opening deal](docs/images/table-overview.png) | ![The settlement panel after a self-drawn win](docs/images/win-settlement.png) |

It is also a research tool. The same seed always gives the same deal, and you can simulate at full speed without graphics, replay hands step by step, or play two strategies against each other. See the [sandbox guide](docs/sandbox.md) (in Chinese).

## How it works

```
screenshot ──▶ read tiles (sites/) ──▶ controller (src/live) ──▶ strategy (src/ai) ──▶ click ──▶ check that it worked
```

To support another Taiwanese mahjong game, add a folder under `sites/` that does two things: turn a screenshot into a table state, and turn "discard this tile" into a position to click. For Japanese mahjong, the rules, the strategy ([how it works and how strong it is](docs/riichi-bot.md), in Chinese) and a practice table are done, but the agent cannot play online riichi games yet.

For development, `npm test` runs every test. Run `npm run build` after changing `src/`.

## Disclaimer

- This project is for academic research and learning only. **Never use it for real-money gambling.** It does not encourage gambling of any kind.
- It is not affiliated with any game or company mentioned here. Names, icons and trademarks belong to their owners.
- The sandbox graphics, tiles and characters are original.
- The code is released under the [MIT License](LICENSE).
