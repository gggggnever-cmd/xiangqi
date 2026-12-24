// Stress test: many full games (engine vs engine at all levels, and random
// movers), cross-checking every position against tests/ref-rules.js.
// Run: node tests/stress.js [threads] [rules|strength]   (writes tests/stress-report-<phase>.json)
"use strict";
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");

// Match list: [red, black, count]. Levels alternate colours by listing both ways.
// Phase "rules": many quick games to stress rules and colours.
// Phase "strength": fewer games with the slow levels, to rank the levels.
const PLANS = {
  rules: [
    ["random", "random", 70],
    ["beginner", "random", 12], ["random", "beginner", 12],
    ["easy", "random", 10], ["random", "easy", 10],
    ["beginner", "beginner", 8], ["easy", "easy", 8], ["normal", "normal", 6],
    ["beginner", "easy", 6], ["easy", "beginner", 6],
    ["beginner", "normal", 6], ["normal", "beginner", 6],
    ["easy", "normal", 6], ["normal", "easy", 6]
  ],
  extra: [
    ["learner", "random", 4], ["random", "learner", 4],
    ["veryeasy", "learner", 3], ["learner", "veryeasy", 3],
    ["veryeasy", "beginner", 2], ["beginner", "veryeasy", 2],
    ["normal", "random", 4], ["random", "normal", 4],
    ["easy", "normal", 3], ["normal", "easy", 3],
    ["beginner", "normal", 2], ["normal", "beginner", 2]
  ],
  strength: [
    ["normal", "hard", 2], ["hard", "normal", 2],
    ["easy", "hard", 1], ["hard", "easy", 1],
    ["master", "hard", 1], ["hard", "master", 1],
    ["master", "normal", 1], ["normal", "master", 1]
  ]
};
const PHASE = process.argv[3] || "rules";
const PLAN = PLANS[PHASE];
const MAX_PLIES = PHASE === "strength" ? 160 : 240;

if (isMainThread) {
  const threads = +process.argv[2] || 4;
  const jobs = [];
  for (const [red, black, n] of PLAN) for (let i = 0; i < n; i++) jobs.push({ id: jobs.length, red, black, maxPlies: MAX_PLIES });
  // Heavy games first so the pool finishes together.
  const weight = { random: 0, learner: 0, veryeasy: 1, beginner: 1, easy: 2, normal: 3, hard: 4, master: 5 };
  jobs.sort((a, b) => (weight[b.red] + weight[b.black]) - (weight[a.red] + weight[a.black]));
  const results = [];
  let next = 0, live = 0;
  const t0 = Date.now();
  const out = path.join(__dirname, `stress-report-${PHASE}.json`);
  const done = () => {
    results.sort((a, b) => a.id - b.id);
    fs.writeFileSync(out, JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), games: results }, null, 1));
    const problems = results.reduce((n, g) => n + g.problems.length, 0);
    console.log(`${results.length} games, ${problems} problems, ${Math.round((Date.now() - t0) / 1000)}s -> ${out}`);
    process.exit(problems ? 1 : 0);
  };
  const spawn = () => {
    if (next >= jobs.length) { if (live === 0) done(); return; }
    const job = jobs[next++];
    live++;
    const w = new Worker(__filename, { workerData: job });
    w.on("message", (r) => {
      results.push(r);
      if (PHASE === "strength" || results.length % 10 === 0 || r.problems.length) console.log(`  ${results.length}/${jobs.length} ${r.red} v ${r.black}: ${r.result} in ${r.plies}${r.problems.length ? "  PROBLEMS " + JSON.stringify(r.problems.slice(0, 3)) : ""}`);
    });
    w.on("error", (e) => { results.push({ ...job, result: "crash", plies: 0, problems: ["worker crash: " + e.message], times: {} }); });
    w.on("exit", () => { live--; spawn(); });
  };
  for (let i = 0; i < threads; i++) spawn();
} else {
  const ctx = vm.createContext({ console, Math, Date });
  for (const f of ["vendor/xqwlight/book.js", "vendor/xqwlight/position.js", "vendor/xqwlight/search.js", "src/game.js"])
    vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
  const XQ = vm.runInContext("XQ", ctx);
  const SRC = vm.runInContext("SRC", ctx), DST = vm.runInContext("DST", ctx);
  const ref = require("./ref-rules.js");
  const job = workerData;
  const problems = [];
  const note = (ply, msg) => { if (problems.length < 20) problems.push(`ply ${ply}: ${msg}`); };
  const key = (mv) => { const a = XQ.sqToColRow(SRC(mv)), b = XQ.sqToColRow(DST(mv)); return `${a.col},${a.row}-${b.col},${b.row}`; };
  const refKey = (m) => `${m[1]},${m[0]}-${m[3]},${m[2]}`;
  const times = {};
  const colourCounts = { red: 0, yellow: 0 };
  const moves = [];
  let pos = XQ.replay([]);
  let result = "ply cap", winner = null, reason = null;

  for (let ply = 0; ply < job.maxPlies; ply++) {
    const b = ref.fromXQ(pos, XQ);
    const side = pos.sdPlayer;
    // 1. legal moves agree
    const mine = XQ.legalMoves(pos).map(key).sort();
    const theirs = ref.legal(b, side).map(refKey).sort();
    if (mine.join() !== theirs.join()) {
      note(ply, `legal moves differ: engine-only ${mine.filter((m) => !theirs.includes(m))} ref-only ${theirs.filter((m) => !mine.includes(m))}`);
    }
    // 2. check flag agrees
    if (pos.inCheck() !== ref.inCheck(b, side)) note(ply, `check flag engine ${pos.inCheck()} ref ${ref.inCheck(b, side)}`);
    // 3. threat colours agree for both sides (player's pieces and the AI-side switch)
    const fen = pos.toFen(), lists = pos.mvList.length;
    for (const s of [0, 1]) {
      const got = {}, m = XQ.threatMap(pos, s);
      for (const k in m) { const cr = XQ.sqToColRow(+k); got[cr.col + "," + cr.row] = m[k]; colourCounts[m[k]]++; }
      const want = ref.threats(b, s);
      const all = new Set([...Object.keys(got), ...Object.keys(want)]);
      for (const k of all) if (got[k] !== want[k]) note(ply, `colour side ${s} at ${k}: game ${got[k] || "none"} ref ${want[k] || "none"}`);
    }
    if (pos.toFen() !== fen || pos.mvList.length !== lists) note(ply, "threatMap changed the position");
    // 4. game end agrees with "no legal moves loses"
    const o = XQ.outcome(pos);
    if (theirs.length === 0 && !(o && o.winner === 1 - side)) note(ply, `ref says side ${side} has no moves, outcome ${JSON.stringify(o)}`);
    if (o && (o.reason === "checkmate" || o.reason === "no legal moves") && theirs.length) note(ply, `outcome ${o.reason} but ref has ${theirs.length} moves`);
    if (o) { result = o.winner === -1 ? "draw" : o.winner === 0 ? "red" : "black"; winner = o.winner; reason = o.reason; break; }
    // 5. pick a move
    const level = side === 0 ? job.red : job.black;
    let mv;
    const t = Date.now();
    if (level === "random") {
      const legalMvs = XQ.legalMoves(pos);
      mv = legalMvs[Math.floor(Math.random() * legalMvs.length)];
    } else {
      mv = XQ.bestMove(moves, level);
    }
    const dt = Date.now() - t;
    const tm = times[level] || (times[level] = { n: 0, total: 0, max: 0 });
    tm.n++; tm.total += dt; tm.max = Math.max(tm.max, dt);
    if (!mv || !theirs.includes(key(mv))) { note(ply, `${level} chose illegal move ${mv && key(mv)}`); result = "error"; break; }
    if (!pos.makeMove(mv)) { note(ply, "makeMove refused"); result = "error"; break; }
    moves.push(mv);
  }
  // material at the end, for capped games (chariot 9, cannon/horse 4.5, elephant/advisor 2, soldier 1)
  const val = { R: 9, C: 4.5, H: 4.5, E: 2, A: 2, P: 1, K: 0 };
  let mat = 0;
  for (const row of ref.fromXQ(pos, XQ)) for (const p of row) if (p) mat += (p.s === 0 ? 1 : -1) * val[p.t];
  parentPort.postMessage({ id: job.id, red: job.red, black: job.black, result, reason, plies: moves.length, redMaterialLead: mat, times, colourCounts, problems });
}
