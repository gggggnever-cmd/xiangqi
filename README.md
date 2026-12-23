# Xiangqi: Chinese chess against the computer

Play Chinese chess (象棋) in your browser against a computer opponent. After every move, your pieces that the computer could take turn **red**, and turn **yellow** if you could take back every way it might capture them.

**Play:** https://gggggnever-cmd.github.io/xiangqi/ (works on phones; "Add to Home screen" installs it and it then plays offline).

- Tap a piece to see its moves, tap a dot to move.
- Five strengths from Beginner to Master, undo, play as Red or Black.
- A switch also colours the computer's pieces.

A Zero Studio game. Nothing to pay. Nothing to hide. No ads, no tracking. See [STORY.md](STORY.md) and [PRIVACY.md](PRIVACY.md).

## Credits and licence
The computer opponent and rules are [XiangQi Wizard Light](https://github.com/xqbase/xqwlight) by Morning Yellow (GPL-2.0-or-later), included unmodified in `vendor/xqwlight/`. The piece characters use a small subset of Noto Serif TC (SIL Open Font License 1.1), embedded in `src/style.css`. Everything else is © 2026 Zer0 Software Studio Inc. The whole game is free software under the GNU GPL v3 or later; see [LICENSE](LICENSE).

## For developers
Static files, no build. Serve the folder and open `index.html`.

- `node tests/run.js`: rules (perft, palace, river, flying general, perpetual check), threat colours on set positions, AI games.
- `node tests/stress.js 4 rules`: plays 172 games and checks every position against a separate rules implementation in `tests/ref-rules.js` (`strength` and `extra` phases also exist).
- `JSDOM_PATH=<path to jsdom> node tests/page-smoke.js .`: taps through the page in jsdom (jsdom isn't bundled).
