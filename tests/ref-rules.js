// Reference xiangqi rules written separately from XQWLight, used only by the
// stress test to cross-check legal moves, check, game end and threat colours.
// Board: b[row][col], row 0 = black back rank, row 9 = red back rank.
// Piece: {s: 0 red | 1 black, t: "K","A","E","H","R","C","P"}.
"use strict";

const XQW_TYPE = ["K", "A", "E", "H", "R", "C", "P"];

function fromXQ(pos, XQ) {
  const b = [];
  for (let r = 0; r < 10; r++) {
    b.push([]);
    for (let c = 0; c < 9; c++) {
      const pc = pos.squares[XQ.colRowToSq(c, r)];
      b[r].push(pc ? { s: pc & 8 ? 0 : 1, t: XQW_TYPE[pc & 7] } : null);
    }
  }
  return b;
}

const inB = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
const inPalace = (s, r, c) => c >= 3 && c <= 5 && (s === 0 ? r >= 7 : r <= 2);
const ownHalf = (s, r) => (s === 0 ? r >= 5 : r <= 4);

// Pseudo-legal moves of side s: [[r1,c1,r2,c2], ...]
function pseudo(b, s) {
  const out = [];
  const add = (r1, c1, r2, c2) => {
    if (!inB(r2, c2)) return;
    const t = b[r2][c2];
    if (t && t.s === s) return;
    out.push([r1, c1, r2, c2]);
  };
  for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
    const p = b[r][c];
    if (!p || p.s !== s) continue;
    switch (p.t) {
      case "K":
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
          if (inPalace(s, r + dr, c + dc)) add(r, c, r + dr, c + dc);
        break;
      case "A":
        for (const [dr, dc] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
          if (inPalace(s, r + dr, c + dc)) add(r, c, r + dr, c + dc);
        break;
      case "E":
        for (const [dr, dc] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
          const r2 = r + dr, c2 = c + dc;
          if (inB(r2, c2) && ownHalf(s, r2) && !b[r + dr / 2][c + dc / 2]) add(r, c, r2, c2);
        }
        break;
      case "H":
        for (const [lr, lc, moves] of [[1, 0, [[2, 1], [2, -1]]], [-1, 0, [[-2, 1], [-2, -1]]], [0, 1, [[1, 2], [-1, 2]]], [0, -1, [[1, -2], [-1, -2]]]]) {
          if (!inB(r + lr, c + lc) || b[r + lr][c + lc]) continue;
          for (const [dr, dc] of moves) add(r, c, r + dr, c + dc);
        }
        break;
      case "R":
      case "C":
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let r2 = r + dr, c2 = c + dc, screen = false;
          while (inB(r2, c2)) {
            const t = b[r2][c2];
            if (!screen) {
              if (!t) { add(r, c, r2, c2); }
              else if (p.t === "R") { add(r, c, r2, c2); break; }
              else screen = true;
            } else if (t) { if (t.s !== s) add(r, c, r2, c2); break; }
            r2 += dr; c2 += dc;
          }
        }
        break;
      case "P": {
        const f = s === 0 ? -1 : 1;
        add(r, c, r + f, c);
        if (!ownHalf(s, r)) { add(r, c, r, c + 1); add(r, c, r, c - 1); }
        break;
      }
    }
  }
  return out;
}

function findKing(b, s) {
  for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
    const p = b[r][c];
    if (p && p.s === s && p.t === "K") return [r, c];
  }
  return null;
}

// Is side s's general attacked (including generals facing each other)?
function inCheck(b, s) {
  const k = findKing(b, s);
  if (!k) return true;
  const ok = findKing(b, 1 - s);
  if (ok && ok[1] === k[1]) {
    let blocked = false;
    for (let r = Math.min(k[0], ok[0]) + 1; r < Math.max(k[0], ok[0]); r++) if (b[r][k[1]]) { blocked = true; break; }
    if (!blocked) return true;
  }
  return pseudo(b, 1 - s).some(([, , r2, c2]) => r2 === k[0] && c2 === k[1]);
}

function apply(b, m) {
  const [r1, c1, r2, c2] = m;
  const cap = b[r2][c2];
  b[r2][c2] = b[r1][c1];
  b[r1][c1] = null;
  return cap;
}
function unapply(b, m, cap) {
  const [r1, c1, r2, c2] = m;
  b[r1][c1] = b[r2][c2];
  b[r2][c2] = cap;
}

function legal(b, s) {
  return pseudo(b, s).filter((m) => {
    const cap = apply(b, m);
    const bad = inCheck(b, s);
    unapply(b, m, cap);
    return !bad;
  });
}

// GG's rule, computed independently. Returns {"c,r": "red"|"yellow"} for side s.
function threats(b, s) {
  const out = {};
  const caps = legal(b, 1 - s).filter(([, , r2, c2]) => b[r2][c2] && b[r2][c2].s === s && b[r2][c2].t !== "K");
  const by = {};
  for (const m of caps) (by[m[2] + "," + m[3]] = by[m[2] + "," + m[3]] || []).push(m);
  for (const key in by) {
    const [r, c] = key.split(",").map(Number);
    let allRetake = true;
    for (const m of by[key]) {
      const cap = apply(b, m);
      const retake = legal(b, s).some(([, , r2, c2]) => r2 === r && c2 === c);
      unapply(b, m, cap);
      if (!retake) { allRetake = false; break; }
    }
    out[c + "," + r] = allRetake ? "yellow" : "red";
  }
  if (inCheck(b, s)) { const k = findKing(b, s); out[k[1] + "," + k[0]] = "red"; }
  return out;
}

module.exports = { fromXQ, pseudo, legal, inCheck, threats };
