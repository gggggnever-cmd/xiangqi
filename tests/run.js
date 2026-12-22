// Node test runner: node tests/run.js  (no dependencies)
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const ctx = vm.createContext({ console, Math, Date });
for (const f of ["vendor/xqwlight/book.js", "vendor/xqwlight/position.js",
  "vendor/xqwlight/search.js", "src/game.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
}
const XQ = vm.runInContext("XQ", ctx);
const G = (name) => vm.runInContext(name, ctx);
const MOVE = G("MOVE");

let failed = 0, passed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + JSON.stringify(extra) : "")); }
}
const sq = (col, row) => XQ.colRowToSq(col, row);
const mv = (c1, r1, c2, r2) => MOVE(sq(c1, r1), sq(c2, r2));
function colours(fen, side) {
  const pos = XQ.newPosition(fen);
  const m = XQ.threatMap(pos, side);
  const out = {};
  for (const k in m) { const cr = XQ.sqToColRow(+k); out[cr.col + "," + cr.row] = m[k]; }
  return out;
}

// ---------- Rules ----------
console.log("Rules");
function perft(pos, d) {
  if (d === 0) return 1;
  let n = 0;
  for (const m of pos.generateMoves(null)) {
    if (!pos.makeMove(m)) continue;
    n += perft(pos, d - 1);
    pos.undoMakeMove();
  }
  return n;
}
{
  const pos = XQ.newPosition();
  // Published xiangqi perft for the start position: 44, 1920, 79666.
  check("perft 1 = 44", perft(pos, 1) === 44);
  check("perft 2 = 1920", perft(pos, 2) === 1920);
  check("perft 3 = 79666", perft(pos, 3) === 79666);
}
{
  // Flying general: kings on the same file with one red advisor between.
  // The advisor may not step off the file.
  const pos = XQ.newPosition("4k4/9/9/9/9/9/9/9/4A4/4K4 w - - 0 1");
  const fromA = XQ.legalMovesFrom(pos, sq(4, 8));
  check("flying general: blocking advisor is pinned", fromA.length === 0, fromA.length);
  const fromK = XQ.legalMovesFrom(pos, sq(4, 9)).map(m => XQ.sqToColRow(G("DST")(m)));
  check("general stays in palace (no move to col 2/6)", fromK.every(c => c.col >= 3 && c.col <= 5 && c.row >= 7));
}
{
  // Elephant cannot cross the river; it moves in 2x2 diagonals inside its half.
  const pos = XQ.newPosition("3k5/9/9/9/9/2B6/9/9/9/4K4 w - - 0 1");
  const ds = XQ.legalMovesFrom(pos, sq(2, 5)).map(m => XQ.sqToColRow(G("DST")(m)));
  check("elephant on river bank cannot cross", ds.every(c => c.row >= 5), ds);
  check("elephant has 2 moves from bank", ds.length === 2, ds.length);
}
{
  // Soldier: forward only before the river, sideways after.
  const before = XQ.newPosition("3k5/9/9/9/9/9/4P4/9/9/5K3 w - - 0 1");
  check("soldier before river: 1 move", XQ.legalMovesFrom(before, sq(4, 6)).length === 1);
  const after = XQ.newPosition("3k5/9/9/9/4P4/9/9/9/9/5K3 w - - 0 1");
  check("soldier after river: 3 moves", XQ.legalMovesFrom(after, sq(4, 4)).length === 3);
}
{
  // Horse leg block: a piece next to the horse blocks that direction.
  const pos = XQ.newPosition("3k5/9/9/9/9/9/9/4N4/4P4/5K3 w - - 0 1");
  check("blocked horse leg removes 2 moves", XQ.legalMovesFrom(pos, sq(4, 7)).length === 6);
}
{
  // Checkmate detection: double chariot mate.
  const pos = XQ.newPosition("3k5/R8/9/9/9/9/9/9/9/R3K4 w - - 0 1");
  pos.makeMove(mv(0, 9, 0, 0)); // Ra9-a0+ (back rank), other rook covers rank 1
  const o = XQ.outcome(pos);
  check("double chariot checkmate is detected", o && o.winner === 0 && o.reason === "checkmate", o);
}
{
  // Stalemate counts as a loss in xiangqi.
  // Black general on d0 (col 3,row 0); red rook on row 1 and red cannon setup.
  const pos = XQ.newPosition("3k5/R8/9/9/9/9/9/9/9/4K4 b - - 0 1");
  // Black king can go e0? (col4,row0) -> faces red king on file e: illegal. d1 covered by rook. So no move.
  const o = XQ.outcome(pos);
  check("no legal moves loses (stalemate)", o && o.winner === 0, o);
}
{
  // Perpetual check is a loss for the checking side (XQWLight rule).
  const pos = XQ.newPosition("4k4/9/9/9/9/9/9/9/4R4/5K3 b - - 0 1");
  const cycle = [mv(4, 0, 3, 0), mv(4, 8, 3, 8), mv(3, 0, 4, 0), mv(3, 8, 4, 8)];
  let o = null;
  for (let r = 0; r < 4 && !o; r++) {
    for (const m of cycle) {
      if (!pos.legalMove(m) || !pos.makeMove(m)) { o = { illegal: XQ.sqToColRow(G("SRC")(m)) }; break; }
      o = XQ.outcome(pos);
      if (o) break;
    }
  }
  check("perpetual check by red loses for red", o && o.winner === 1 && o.reason === "perpetual check", o);
}

// ---------- Threat colours ----------
console.log("Threat colours");
{
  // Red chariot c4 (col2,row5) attacked by black chariot on c0... wait row 0 has black king.
  // Black chariot c? : put black rook col2,row1; red rook col2,row5; no defender.
  const c = colours("4k4/2r6/9/9/9/2R6/9/9/9/3K5 w - - 0 1", 0);
  check("undefended attacked chariot is red", c["2,5"] === "red", c);
}
{
  // Same, but a red horse defends c5 square (horse at col1,row7 -> col2,row5).
  const c = colours("4k4/2r6/9/9/9/2R6/9/1N7/9/3K5 w - - 0 1", 0);
  check("defended attacked chariot is yellow", c["2,5"] === "yellow", c);
  check("horse not attacked has no colour", c["1,7"] === undefined, c);
}
{
  // Cannon attack needs exactly one screen.
  const noScreen = colours("4k4/2c6/9/9/9/2R6/9/9/9/3K5 w - - 0 1", 0);
  check("cannon with no screen does not threaten", noScreen["2,5"] === undefined, noScreen);
  const screen = colours("4k4/2c6/9/2p6/9/2R6/9/9/9/3K5 w - - 0 1", 0);
  check("cannon over one screen threatens", screen["2,5"] === "red", screen);
}
{
  // Pinned attacker: black chariot on e-file shields its general from red chariot;
  // capturing sideways would expose the general, so it is not a real threat.
  // Black K e0 (4,0), black R e3 (4,3), red R e8 (4,8), red horse at f3 (5,3) next to black R.
  const c = colours("4k4/9/9/4rN3/9/9/9/9/4R4/3K5 w - - 0 1", 0);
  check("pinned attacker does not threaten", c["5,3"] === undefined, c);
}
{
  // Pinned defender: red chariot on d-file defends square, but moving would allow flying general?
  // Red K d9 (3,9), black K d0? kings can't face directly; put red advisor... use simpler:
  // Red piece target at (6,5) attacked by black rook (6,1). Red defender rook at (3,5) on same rank,
  // but it is pinned on file d by black rook (3,2) against red king (3,9).
  const c = colours("5k3/6r2/3r5/9/9/3R2P2/9/9/9/3K5 w - - 0 1", 0);
  check("pinned defender does not protect", c["6,5"] === "red", c);
  const c2 = colours("5k3/6r2/9/9/9/3R2P2/9/9/9/3K5 w - - 0 1", 0);
  check("unpinned defender protects", c2["6,5"] === "yellow", c2);
}
{
  // General in check is red.
  const c = colours("3k5/9/9/9/9/9/9/9/9/3RK4 b - - 0 1", 1);
  check("general in check is red", c["3,0"] === "red", c);
}
{
  // Colours are computed for the side asked, whoever is to move.
  const a = colours("4k4/2r6/9/9/9/2R6/9/9/9/3K5 b - - 0 1", 0);
  check("works when the other side is to move", a["2,5"] === "red", a);
  const b = colours("4k4/2r6/9/9/9/2R6/9/9/9/3K5 w - - 0 1", 1);
  check("AI side pieces can be coloured too", b["2,1"] === "red", b);
}
{
  // threatMap must leave the position unchanged.
  const pos = XQ.newPosition("4k4/2r6/9/9/9/2R6/9/1N7/9/3K5 w - - 0 1");
  const before = pos.toFen();
  XQ.threatMap(pos, 0); XQ.threatMap(pos, 1);
  check("threatMap leaves position unchanged", pos.toFen() === before && pos.mvList.length === 1);
}

// ---------- AI ----------
console.log("AI games");
function playGame(redLevel, blackLevel, maxPlies) {
  const moves = [];
  let pos = XQ.replay(moves);
  let o = null;
  for (let ply = 0; ply < maxPlies; ply++) {
    const level = pos.sdPlayer === 0 ? redLevel : blackLevel;
    let m;
    if (level === "random") {
      const legal = XQ.legalMoves(pos);
      m = legal[Math.floor(Math.random() * legal.length)];
    } else {
      m = XQ.bestMove(moves, level);
    }
    if (!m || !pos.legalMove(m) || !pos.makeMove(m)) return { error: "illegal or no move", ply };
    moves.push(m);
    // threat colours each move must not throw or change the game
    XQ.threatMap(pos, 0); XQ.threatMap(pos, 1);
    o = XQ.outcome(pos);
    if (o) return { o, plies: moves.length };
  }
  return { o: null, plies: moves.length };
}
{
  let wins = 0;
  for (let g = 0; g < 3; g++) {
    const r = playGame("easy", "random", 300);
    if (r.error) { check("easy vs random game " + g, false, r); continue; }
    if (r.o && r.o.winner === 0) wins++;
    console.log("    easy vs random: " + JSON.stringify(r));
  }
  check("Easy AI beats a random mover 3/3", wins === 3, wins);
  for (let g = 0; g < 2; g++) {
    const r = playGame("beginner", "easy", 400);
    console.log("    beginner vs easy: " + JSON.stringify(r));
    check("full engine game " + g + " ends cleanly", !r.error, r);
  }
  const t = Date.now();
  // A middlegame position out of the opening book.
  XQ.bestMove([], "normal", "r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2B1NC1/9/RN1AKA2R b - - 0 1");
  const ms = Date.now() - t;
  check("Normal level answers within 2.5s (" + ms + "ms)", ms < 2500);
  const t2 = Date.now();
  XQ.bestMove([], "master", "r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2B1NC1/9/RN1AKA2R b - - 0 1");
  const ms2 = Date.now() - t2;
  check("Master level answers within 10s (" + ms2 + "ms)", ms2 < 10000);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
