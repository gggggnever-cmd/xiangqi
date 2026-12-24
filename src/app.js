/*
 * app.js - board, touch input, AI turns and threat colours.
 * Copyright (C) 2026 Zer0 Software Studio Inc. GPL-3.0-or-later.
 */
"use strict";
{
  const NAMES = [
    ["帥", "仕", "相", "傌", "俥", "炮", "兵"], // red
    ["將", "士", "象", "馬", "車", "砲", "卒"]  // black
  ];
  const STORE = "xiangqi.v1";
  const $ = (id) => document.getElementById(id);
  const boardEl = $("board"), piecesEl = $("pieces"), statusEl = $("status");

  // ---- state ----
  let state = { moves: [], human: 0, level: "normal", showAi: false };
  let pos = XQ.replay([]);
  let selected = 0;        // selected square (0 = none)
  let thinking = false;
  let over = null;         // outcome or null
  let animateMove = 0;     // move to animate on next render
  let reqId = 0;
  let resultHidden = false; // player closed the result card to look at the board
  let note = "";            // one-off message shown in the status line
  let confirmUntil = 0;     // New game / side change asks for a second tap during a game
  let confirmWhat = "";

  function load(saved) {
    try {
      const s = saved && saved.moves ? saved : JSON.parse(localStorage.getItem(STORE) || "null");
      if (s && Array.isArray(s.moves)) {
        const p = XQ.replay(s.moves);
        state = { moves: s.moves.slice(), human: s.human === 1 ? 1 : 0,
          level: XQ.levelById(s.level).id, showAi: !!s.showAi };
        pos = p;
      }
    } catch (e) { /* bad or missing save: start fresh */ }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage off */ }
  }

  // ---- engine (worker, with a main-thread fallback) ----
  let worker = null, workerOk = true;
  function makeWorker() {
    if (!workerOk || typeof Worker === "undefined") return null;
    try {
      const w = new Worker("src/engine-worker.js");
      w.onmessage = (e) => onEngine(e.data);
      w.onerror = () => { workerOk = false; worker = null; if (thinking) runEngine(); };
      return w;
    } catch (e) { workerOk = false; return null; }
  }
  function stopEngine() {
    reqId++;
    thinking = false;
    if (worker) { worker.terminate(); worker = null; }
  }
  function runEngine() {
    const id = ++reqId;
    thinking = true;
    if (!worker) worker = makeWorker();
    const msg = { id, moves: state.moves.slice(), level: state.level };
    if (worker) { worker.postMessage(msg); return; }
    setTimeout(() => {
      if (id !== reqId) return;
      let mv = 0;
      try { mv = XQ.bestMove(msg.moves, msg.level); } catch (e) { mv = 0; }
      onEngine({ id, mv });
    }, 60);
  }
  let lastMoveAt = 0;
  function onEngine(d) {
    if (d.id !== reqId) return;
    if (d.error) {
      // Worker broke: search on the page instead of playing a random move.
      workerOk = false;
      if (worker) { worker.terminate(); worker = null; }
      runEngine();
      return;
    }
    // Let the player's own move finish sliding before the reply (book moves are instant).
    const wait = 320 - (Date.now() - lastMoveAt);
    if (wait > 0) { setTimeout(() => onEngine(d), wait); return; }
    thinking = false;
    let mv = d.mv;
    if (!mv || !pos.legalMove(mv)) {
      // Should not happen; play any legal move rather than freeze.
      const legal = XQ.legalMoves(pos);
      mv = legal[0] || 0;
    }
    if (mv) play(mv);
    else render();
  }

  // ---- moves ----
  function play(mv) {
    if (!pos.legalMove(mv) || !pos.makeMove(mv)) return false;
    state.moves.push(mv);
    lastMoveAt = Date.now();
    selected = 0;
    animateMove = mv;
    over = XQ.outcome(pos);
    save();
    render();
    if (!over && pos.sdPlayer !== state.human) runEngine();
    return true;
  }

  function aiToMoveCheck() {
    over = XQ.outcome(pos);
    if (!over && pos.sdPlayer !== state.human && !thinking) runEngine();
  }

  function newGame(human) {
    stopEngine();
    if (human === 0 || human === 1) state.human = human;
    state.moves = [];
    pos = XQ.replay([]);
    selected = 0; over = null; animateMove = 0; resultHidden = false;
    save();
    render();
    aiToMoveCheck();
    render();
  }

  function undo() {
    stopEngine();
    const m = state.moves.slice();
    // Take back moves until one of the player's own moves is removed.
    let removedHuman = false;
    while (m.length && !removedHuman) {
      const mover = (m.length - 1) % 2; // side that made the last move (red = 0 moves first)
      m.pop();
      if (mover === state.human) removedHuman = true;
    }
    if (!removedHuman) { aiToMoveCheck(); render(); return; }
    state.moves = m;
    pos = XQ.replay(m);
    selected = 0; over = null; animateMove = 0; resultHidden = false;
    note = m.length ? "Took back your last move" : "Took back your first move";
    save();
    render();
  }

  // ---- input ----
  function toDisplay(sq) {
    const c = XQ.sqToColRow(sq);
    return state.human === 0 ? c : { col: 8 - c.col, row: 9 - c.row };
  }
  function fromDisplay(col, row) {
    return state.human === 0 ? XQ.colRowToSq(col, row) : XQ.colRowToSq(8 - col, 9 - row);
  }
  boardEl.addEventListener("click", (e) => {
    if (over || thinking || pos.sdPlayer !== state.human) return;
    const r = boardEl.getBoundingClientRect();
    const col = Math.floor((e.clientX - r.left) / r.width * 9);
    const row = Math.floor((e.clientY - r.top) / r.height * 10);
    if (col < 0 || col > 8 || row < 0 || row > 9) return;
    const sq = fromDisplay(col, row);
    const pc = pos.squares[sq];
    if (pc && XQ.pieceSide(pc) === state.human) {
      selected = selected === sq ? 0 : sq;
      render();
      return;
    }
    if (selected) {
      const mv = MOVE(selected, sq);
      const legal = XQ.legalMovesFrom(pos, selected);
      if (legal.indexOf(mv) >= 0) { play(mv); return; }
      selected = 0;
      render();
    }
  });

  // ---- drawing ----
  function drawLines() {
    const L = [];
    const x = (c) => 50 + c * 100, y = (r) => 50 + r * 100;
    L.push(`<rect class="frame" x="40" y="40" width="820" height="920" fill="none" stroke="currentColor"/>`);
    for (let r = 0; r < 10; r++) L.push(`<line x1="${x(0)}" y1="${y(r)}" x2="${x(8)}" y2="${y(r)}"/>`);
    for (let c = 0; c < 9; c++) {
      if (c === 0 || c === 8) L.push(`<line x1="${x(c)}" y1="${y(0)}" x2="${x(c)}" y2="${y(9)}"/>`);
      else {
        L.push(`<line x1="${x(c)}" y1="${y(0)}" x2="${x(c)}" y2="${y(4)}"/>`);
        L.push(`<line x1="${x(c)}" y1="${y(5)}" x2="${x(c)}" y2="${y(9)}"/>`);
      }
    }
    for (const top of [0, 7]) {
      L.push(`<line x1="${x(3)}" y1="${y(top)}" x2="${x(5)}" y2="${y(top + 2)}"/>`);
      L.push(`<line x1="${x(5)}" y1="${y(top)}" x2="${x(3)}" y2="${y(top + 2)}"/>`);
    }
    // small corner marks on cannon and soldier points
    const marks = [[1, 2], [7, 2], [1, 7], [7, 7], [0, 3], [2, 3], [4, 3], [6, 3], [8, 3], [0, 6], [2, 6], [4, 6], [6, 6], [8, 6]];
    const d = 8, l = 22;
    for (const [c, r] of marks) {
      for (const sx of [-1, 1]) {
        if ((c === 0 && sx < 0) || (c === 8 && sx > 0)) continue;
        for (const sy of [-1, 1]) {
          const px = x(c) + sx * d, py = y(r) + sy * d;
          L.push(`<path d="M${px + sx * l} ${py} H${px} V${py + sy * l}"/>`);
        }
      }
    }
    L.push(`<text x="${x(1.5)}" y="${y(4.5) + 18}" text-anchor="middle">楚 河</text>`);
    L.push(`<text x="${x(6.5)}" y="${y(4.5) + 18}" text-anchor="middle">漢 界</text>`);
    $("lines").innerHTML = L.join("");
    $("lines").style.color = "var(--line)";
  }

  const pct = (d) => ({ left: ((d.col + 0.5) / 9 * 100) + "%", top: ((d.row + 0.5) / 10 * 100) + "%" });

  function render() {
    const humanColours = XQ.threatMap(pos, state.human);
    const aiColours = state.showAi ? XQ.threatMap(pos, 1 - state.human) : {};
    const hints = selected ? XQ.legalMovesFrom(pos, selected).map(DST) : [];
    const last = state.moves.length ? state.moves[state.moves.length - 1] : 0;
    const html = [];

    if (last) {
      for (const [sq, cls] of [[SRC(last), "mark from"], [DST(last), "mark"]]) {
        const p = pct(toDisplay(sq));
        html.push(`<div class="${cls}" style="left:${p.left};top:${p.top}"></div>`);
      }
    }
    for (let sq = 0; sq < 256; sq++) {
      const pc = pos.squares[sq];
      if (!pc || !IN_BOARD(sq)) continue;
      const side = XQ.pieceSide(pc), type = XQ.pieceType(pc);
      const p = pct(toDisplay(sq));
      const colour = humanColours[sq] || aiColours[sq];
      const cls = ["pc", side === 0 ? "r" : "b"];
      if (colour) cls.push("threat-" + colour);
      if (sq === selected) cls.push("sel");
      const label = (side === 0 ? "Red " : "Black ") + ["general", "advisor", "elephant", "horse", "chariot", "cannon", "soldier"][type] +
        (colour === "red" ? ", can be taken" : colour === "yellow" ? ", can be taken but protected" : "");
      html.push(`<div class="${cls.join(" ")}" data-sq="${sq}" style="left:${p.left};top:${p.top}" aria-label="${label}"><span>${NAMES[side][type]}</span></div>`);
    }
    for (const sq of hints) {
      const p = pct(toDisplay(sq));
      html.push(`<div class="hint${pos.squares[sq] ? " cap" : ""}" style="left:${p.left};top:${p.top}"></div>`);
    }
    piecesEl.innerHTML = html.join("");

    // Slide the piece that just moved from its old point.
    if (animateMove && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const el = piecesEl.querySelector(`.pc[data-sq="${DST(animateMove)}"]`);
      if (el) {
        const a = toDisplay(SRC(animateMove)), b = toDisplay(DST(animateMove));
        const w = boardEl.clientWidth / 9, h = boardEl.clientHeight / 10;
        el.classList.add("moving");
        el.style.transform = `translate(calc(-50% + ${(a.col - b.col) * w}px), calc(-50% + ${(a.row - b.row) * h}px))`;
        el.getBoundingClientRect();
        el.classList.remove("moving");
        el.style.transform = "";
      }
    }
    animateMove = 0;

    // status line
    const inCheck = !over && pos.inCheck();
    statusEl.classList.toggle("check", inCheck);
    if (over) {
      statusEl.textContent = over.winner === -1 ? "Draw" : over.winner === state.human ? "You win" : "The computer wins";
    } else if (thinking || pos.sdPlayer !== state.human) {
      statusEl.textContent = "Computer is thinking…";
    } else {
      const n = Math.floor(state.moves.length / 2) + 1;
      statusEl.textContent = (note ? note + ". " : "") + (inCheck ? "Check! Your move" : "Your move") + (state.moves.length ? ` (move ${n})` : "");
    }

    note = "";
    const res = $("result");
    if (over && !resultHidden) {
      $("resultTitle").textContent = over.winner === -1 ? "Draw" : over.winner === state.human ? "You win!" : "You lose";
      $("resultWhy").textContent = "By " + over.reason + ".";
      res.hidden = false;
    } else res.hidden = true;

    $("undo").disabled = !state.moves.some((_, i) => i % 2 === state.human);
    for (const b of $("levels").children) b.setAttribute("aria-pressed", String(b.dataset.level === state.level));
    for (const b of $("sides").children) b.setAttribute("aria-pressed", String(+b.dataset.side === state.human));
    $("showAi").checked = state.showAi;
  }

  // ---- controls ----
  $("levels").innerHTML = XQ.LEVELS.map((l) => `<button data-level="${l.id}">${l.name}${l.hint ? `<small>${l.hint}</small>` : ""}</button>`).join("");
  $("levels").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.level = b.dataset.level; save(); render();
  });
  // Starting over during a game needs a second tap, so a slip next to Undo can't wipe it.
  function confirmed(what, btn, label) {
    const midGame = state.moves.some((_, i) => i % 2 === state.human) && !over;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    const reset = () => { btn.textContent = btn.dataset.label; };
    if (!midGame || (confirmWhat === what && Date.now() < confirmUntil)) { confirmWhat = ""; reset(); return true; }
    confirmWhat = what; confirmUntil = Date.now() + 3000;
    btn.textContent = label;
    setTimeout(() => { if (Date.now() >= confirmUntil) reset(); }, 3050);
    return false;
  }
  $("sides").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const side = +b.dataset.side;
    if (side === state.human) return; // already playing this side
    if (confirmed("side" + side, b, "Tap again to restart")) newGame(side);
  });
  $("showAi").addEventListener("change", (e) => { state.showAi = e.target.checked; save(); render(); });
  $("undo").addEventListener("click", undo);
  $("newGame").addEventListener("click", (e) => {
    if (confirmed("new", e.currentTarget, "Tap again to restart")) newGame();
  });
  $("resultNew").addEventListener("click", (e) => { e.stopPropagation(); newGame(); });
  // Tap outside the card to look at the final position.
  $("result").addEventListener("click", (e) => {
    e.stopPropagation();
    if (e.target === $("result")) { resultHidden = true; render(); }
  });
  window.addEventListener("resize", () => render());

  // Keep the game across a page reload inside Claude, and offline install elsewhere.
  const hot = self.claude && self.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => state);
  const start = (data) => {
    load(data);
    drawLines();
    render();
    aiToMoveCheck();
    render();
  };
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data || null);

  if ("serviceWorker" in navigator && location.protocol === "https:" && !hot) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
