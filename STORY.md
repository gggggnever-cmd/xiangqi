# The story of Xiangqi

## Why GG built it
GG wanted a Chinese chess game he could play against the computer that shows danger at a glance: "when a piece is in threat of being taken, it's colored red, and if that piece is protected, it's colored yellow." He wanted it as a web link he can share with family, friends and anyone else, and later as an Android app.

## How it was made
Built on 2026-12-22 by Claude (Claude Code) as a Zero Studio project. Instead of writing a chess engine, it reuses XiangQi Wizard Light by Morning Yellow, a small open-source engine written in plain JavaScript, for the rules and the computer opponent. Fairy-Stockfish, a much stronger engine, was looked at first but needs browser features that free static hosting can't turn on. The only new game logic is the threat colouring, which tries every capture the opponent can legally make and checks whether you can legally take back on that square.
