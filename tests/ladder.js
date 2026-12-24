// Ladder test: each easy level vs stand-in new players and vs the next level up.
// Run: node tests/ladder.js . [games per pairing]  -- easy levels vs stand-in new players (random mover, greedy capturer)
"use strict";
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = process.argv[2] || (workerData && workerData.root);
if (isMainThread) {
  const N = +process.argv[3] || 20;
  const pairs = [["learner","random"],["learner","greedy"],["veryeasy","greedy"],["veryeasy","learner"],["beginner","greedy"],["beginner","veryeasy"]];
  const jobs = [];
  for (const [a, b] of pairs) for (let i = 0; i < N; i++) jobs.push(i % 2 ? { red: b, black: a, A: a, B: b } : { red: a, black: b, A: a, B: b });
  const res = {}; let next = 0, live = 0;
  const spawn = () => {
    if (next >= jobs.length) { if (!live) { for (const k in res) console.log(k, JSON.stringify(res[k])); } return; }
    const job = jobs[next++]; live++;
    const w = new Worker(__filename, { workerData: { ...job, root } });
    w.on("message", (r) => { const k = job.A + " v " + job.B; const o = res[k] || (res[k] = { A: 0, B: 0, draw: 0, cap: 0, plies: 0 });
      if (r.winner === -2) o.cap++; else if (r.winner === -1) o.draw++; else if ((r.winner === 0) === (job.red === job.A)) o.A++; else o.B++; o.plies += r.plies; });
    w.on("exit", () => { live--; spawn(); });
  };
  for (let i = 0; i < 4; i++) spawn();
} else {
  const ctx = vm.createContext({ console, Math, Date });
  for (const f of ["vendor/xqwlight/book.js","vendor/xqwlight/position.js","vendor/xqwlight/search.js","src/game.js"]) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx);
  const XQ = vm.runInContext("XQ", ctx), DST = vm.runInContext("DST", ctx);
  const val = (pc) => [0, 2, 2, 4.5, 9, 4.5, 1][pc & 7];
  const moves = []; let pos = XQ.replay([]); let winner = -2;
  for (let ply = 0; ply < 300; ply++) {
    const o = XQ.outcome(pos); if (o) { winner = o.winner; break; }
    const who = pos.sdPlayer === 0 ? workerData.red : workerData.black;
    let mv;
    const legal = XQ.legalMoves(pos);
    if (who === "random") mv = legal[Math.floor(Math.random() * legal.length)];
    else if (who === "greedy") {
      let best = -1; for (const m of legal) { const t = pos.squares[DST(m)]; if (t && val(t) > best) { best = val(t); mv = m; } }
      if (!mv) mv = legal[Math.floor(Math.random() * legal.length)];
    } else mv = XQ.bestMove(moves, who);
    pos.makeMove(mv); moves.push(mv);
  }
  parentPort.postMessage({ winner, plies: moves.length });
}
