/*
 * game.js - rules helpers and threat colouring on top of XQWLight.
 * Copyright (C) 2026 Zer0 Software Studio Inc.
 * Licensed under the GNU General Public License v3.0 or later (see LICENSE).
 *
 * Plain script (no modules) so the same file runs in the page, in the
 * engine worker and in the Node tests. Needs vendor/xqwlight/position.js
 * (and search.js + book.js for the AI) loaded first.
 */
"use strict";

var XQ = (function () {
  var START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1";

  // Side 0 = red (moves first, "w" in FEN), side 1 = black.
  function newPosition(fen) {
    var pos = new Position();
    pos.fromFen(fen || START_FEN);
    return pos;
  }

  // Replay a game from its start position and move list.
  function replay(moves, fen) {
    var pos = newPosition(fen);
    for (var i = 0; i < moves.length; i++) {
      if (!pos.legalMove(moves[i]) || !pos.makeMove(moves[i])) {
        throw new Error("Illegal move in history at ply " + i);
      }
    }
    return pos;
  }

  // Board coordinates: col 0..8 left to right, row 0..9 top (black) to bottom (red).
  function sqToColRow(sq) { return { col: FILE_X(sq) - FILE_LEFT, row: RANK_Y(sq) - RANK_TOP }; }
  function colRowToSq(col, row) { return COORD_XY(col + FILE_LEFT, row + RANK_TOP); }

  function pieceSide(pc) { return pc === 0 ? -1 : (pc & 8 ? 0 : 1); }
  function pieceType(pc) { return pc & 7; } // 0 king .. 6 pawn

  // All fully legal moves for the side to move.
  function legalMoves(pos) {
    var out = [];
    var mvs = pos.generateMoves(null);
    for (var i = 0; i < mvs.length; i++) {
      if (pos.makeMove(mvs[i])) {
        pos.undoMakeMove();
        out.push(mvs[i]);
      }
    }
    return out;
  }

  function legalMovesFrom(pos, sq) {
    return legalMoves(pos).filter(function (mv) { return SRC(mv) === sq; });
  }

  function findKing(pos, side) {
    var pc = SIDE_TAG(side) + PIECE_KING;
    for (var sq = 0; sq < 256; sq++) if (pos.squares[sq] === pc) return sq;
    return 0;
  }

  // Is the given side's general attacked right now (whoever is to move)?
  function sideInCheck(pos, side) {
    if (pos.sdPlayer === side) return pos.checked();
    pos.nullMove();
    var c = pos.checked();
    pos.undoNullMove();
    return c;
  }

  /*
   * Threat colours, GG's rule:
   *   a piece the other side can take right now  -> "red"
   *   ...but if every way of taking it can be answered by taking back
   *      on that square                            -> "yellow" (protected)
   *   otherwise                                    -> no colour
   * Only fully legal moves count (a pinned attacker or pinned defender
   * doesn't count). The general is red when it is in check; it is never
   * "protected". Returns { sq: "red" | "yellow" } for `side`'s pieces.
   */
  function threatMap(pos, side) {
    var result = {};
    var opp = 1 - side;
    var swapped = false;
    if (pos.sdPlayer !== opp) { pos.nullMove(); swapped = true; }

    var oppSide = SIDE_TAG(side); // pieces we are looking at
    var caps = pos.generateMoves([]); // pseudo-legal captures for opp
    var attacked = {};
    var safe = {};
    for (var i = 0; i < caps.length; i++) {
      var mv = caps[i];
      var dst = DST(mv);
      var target = pos.squares[dst];
      if ((target & oppSide) === 0) continue;
      if (pieceType(target) === PIECE_KING) continue; // handled as check below
      if (!pos.makeMove(mv)) continue; // illegal for the attacker
      attacked[dst] = true;
      var canRetake = false;
      var replies = pos.generateMoves([]);
      for (var j = 0; j < replies.length && !canRetake; j++) {
        if (DST(replies[j]) !== dst) continue;
        if (pos.makeMove(replies[j])) { pos.undoMakeMove(); canRetake = true; }
      }
      pos.undoMakeMove();
      safe[dst] = (safe[dst] === undefined ? true : safe[dst]) && canRetake;
    }
    if (swapped) pos.undoNullMove();

    for (var k in attacked) result[k] = safe[k] ? "yellow" : "red";
    if (sideInCheck(pos, side)) {
      var ks = findKing(pos, side);
      if (ks) result[ks] = "red";
    }
    return result;
  }

  /*
   * Game end after the last move. Returns null while the game goes on, or
   * { winner: 0 | 1 | -1 (draw), reason: string }.
   * Uses XQWLight's own rules: no legal move loses (checkmate or stalemate),
   * repeated perpetual check loses, other three-fold repetition draws,
   * no attacking pieces left draws, 100 plies without a capture draws.
   */
  function outcome(pos) {
    var toMove = pos.sdPlayer;
    if (pos.isMate()) {
      return { winner: 1 - toMove, reason: pos.inCheck() ? "checkmate" : "no legal moves" };
    }
    var rep = pos.repStatus(3);
    if (rep > 0) {
      // repValue depends on search distance; measure it from here.
      var dist = pos.distance;
      pos.distance = 0;
      var v = pos.repValue(rep);
      pos.distance = dist;
      if (v > -WIN_VALUE && v < WIN_VALUE) return { winner: -1, reason: "repetition" };
      // v < 0: the side to move is the one that kept checking (or chasing).
      return { winner: v < 0 ? 1 - toMove : toMove, reason: "perpetual check" };
    }
    if (pos.captured()) {
      var material = false;
      for (var sq = 0; sq < 256; sq++) {
        if (IN_BOARD(sq) && (pos.squares[sq] & 7) > 2) { material = true; break; }
      }
      if (!material) return { winner: -1, reason: "no attacking pieces left" };
    } else if (pos.pcList.length > 100) {
      var cap = false;
      for (var i = 2; i <= 100; i++) {
        if (pos.pcList[pos.pcList.length - i] > 0) { cap = true; break; }
      }
      if (!cap) return { winner: -1, reason: "50 moves each without a capture" };
    }
    return null;
  }

  // AI levels. `soft`: no new search depth starts after this many ms.
  // `hard`: the search stops mid-depth at this many ms and plays the best
  // move from the last finished depth, so a move never takes much longer.
  // "learner" plays like someone who has just learned the moves; "slip"
  // is the share of moves a level plays the learner way instead of searching.
  var LEVELS = [
    { id: "learner", name: "Easy learning mode", hint: "Easiest", learner: true },
    { id: "veryeasy", name: "Very easy", depth: 1, soft: 150, hard: 400, slip: 0.55 },
    { id: "beginner", name: "Beginner", depth: 2, soft: 200, hard: 600, slip: 0 },
    { id: "easy", name: "Easy", depth: 3, soft: 300, hard: 900 },
    { id: "normal", name: "Normal", depth: 64, soft: 500, hard: 1500 },
    { id: "hard", name: "Hard", depth: 64, soft: 1500, hard: 4000 },
    { id: "master", name: "Master", depth: 64, soft: 4000, hard: 9000 }
  ];

  function levelById(id) {
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === id) return LEVELS[i];
    return LEVELS[2];
  }

  var ABORT = { abort: true };

  // Same as XQWLight's Search.searchMain, plus a hard time limit. XQWLight
  // only looks at the clock between depths, and one depth can take many
  // times longer than the last. The engine files stay unmodified.
  function timedSearch(pos, maxDepth, softMs, hardMs) {
    var s = new Search(pos, 16);
    var book = pos.bookMove();
    if (book > 0) {
      pos.makeMove(book);
      var rep = pos.repStatus(3);
      pos.undoMakeMove();
      if (rep === 0) return book;
    }
    s.hashTable = [];
    for (var i = 0; i <= s.hashMask; i++) s.hashTable.push({ depth: 0, flag: 0, vl: 0, mv: 0, zobristLock: 0 });
    s.killerTable = [];
    for (i = 0; i < LIMIT_DEPTH; i++) s.killerTable.push([0, 0]);
    s.historyTable = [];
    for (i = 0; i < 4096; i++) s.historyTable.push(0);
    s.mvResult = 0;
    s.allNodes = 0;
    pos.distance = 0;

    var t0 = Date.now(), deadline = t0 + hardMs, count = 0;
    var full = s.searchFull, quiesc = s.searchQuiesc;
    s.searchFull = function () {
      if ((++count & 255) === 0 && Date.now() > deadline) throw ABORT;
      return full.apply(this, arguments);
    };
    s.searchQuiesc = function () {
      if ((++count & 255) === 0 && Date.now() > deadline) throw ABORT;
      return quiesc.apply(this, arguments);
    };

    var best = 0;
    try {
      for (var d = 1; d <= maxDepth; d++) {
        var vl = s.searchRoot(d);
        best = s.mvResult;
        if (Date.now() - t0 > softMs) break;
        if (vl > WIN_VALUE || vl < -WIN_VALUE) break;
        if (s.searchUnique(1 - WIN_VALUE, d)) break;
      }
    } catch (e) {
      if (e !== ABORT) throw e;
      // The position is left mid-search; callers pass a throwaway copy.
    }
    return best || s.mvResult;
  }

  // Runs the engine on a fresh copy of the game. Returns a move (0 if none).
  // Rough piece values for the learner (soldier is worth more over the river).
  function pieceValue(pc, sq) {
    switch (pc & 7) {
      case PIECE_ROOK: return 9;
      case PIECE_CANNON: case PIECE_KNIGHT: return 4.5;
      case PIECE_BISHOP: case PIECE_ADVISOR: return 2;
      case PIECE_PAWN: return AWAY_HALF(sq, pc & 8 ? 0 : 1) ? 2 : 1;
      default: return 0;
    }
  }

  /*
   * Easiest level (shown as Easy learning mode): no look-ahead at all, the way a new player moves.
   * Stockfish weakens its low skill levels by adding random bias to the
   * scores of weaker candidate moves; a depth-1 engine still grabs every
   * hanging piece, which is what makes "level 1" bots too hard for new
   * players. So this level also only notices captures some of the time,
   * never checks whether its own pieces are attacked, and plays a mate in
   * one only sometimes. Moves still look natural: it prefers developing
   * pieces and pushing soldiers, and leaves its general alone.
   */
  function learnerMove(pos, rnd) {
    rnd = rnd || Math.random;
    var legal = legalMoves(pos);
    if (!legal.length) return 0;
    // Like a person: almost always takes back right after a trade, otherwise often misses captures.
    var n = pos.mvList.length;
    var justTraded = n > 1 && pos.pcList[n - 1] > 0;
    var seesCaptures = rnd() < (justTraded ? 0.8 : 0.45);
    var ownLast = n > 2 ? pos.mvList[n - 2] : 0;
    var takesMate = rnd() < 0.3;
    var side = pos.sdPlayer;
    var best = 0, bestScore = -1e9;
    for (var i = 0; i < legal.length; i++) {
      var mv = legal[i], src = SRC(mv), dst = DST(mv);
      var pc = pos.squares[src], type = pc & 7, target = pos.squares[dst];
      var score = rnd() * 4;
      var fromBack = side === 0 ? RANK_Y(src) - RANK_TOP >= 7 : RANK_Y(src) - RANK_TOP <= 2;
      if (type === PIECE_KING) score -= pos.inCheck() ? 0 : 6;
      else if (type === PIECE_ADVISOR || type === PIECE_BISHOP) score -= 1;
      else if (type === PIECE_PAWN) score += SQUARE_FORWARD(src, side) === dst ? 1.5 : 0.5;
      else score += fromBack ? 2 : 1;
      if (target && seesCaptures) score += pieceValue(target, dst) * (0.6 + rnd() * 0.6);
      if (ownLast && src === DST(ownLast) && dst === SRC(ownLast)) score -= 1.5; // don't shuffle back
      if (takesMate) {
        pos.makeMove(mv);
        var mate = pos.isMate();
        pos.undoMakeMove();
        if (mate) score += 100;
      }
      if (score > bestScore) { bestScore = score; best = mv; }
    }
    return best;
  }

  // Runs the engine on a fresh copy of the game. Returns a move (0 if none).
  function bestMove(moves, levelId, fen) {
    var lv = levelById(levelId);
    var pos = replay(moves, fen);
    if (lv.learner || (lv.slip && Math.random() < lv.slip)) return learnerMove(pos);
    return timedSearch(pos, lv.depth, lv.soft, lv.hard);
  }

  return {
    START_FEN: START_FEN,
    LEVELS: LEVELS,
    levelById: levelById,
    newPosition: newPosition,
    replay: replay,
    sqToColRow: sqToColRow,
    colRowToSq: colRowToSq,
    pieceSide: pieceSide,
    pieceType: pieceType,
    legalMoves: legalMoves,
    legalMovesFrom: legalMovesFrom,
    findKing: findKing,
    sideInCheck: sideInCheck,
    threatMap: threatMap,
    outcome: outcome,
    bestMove: bestMove,
    learnerMove: learnerMove
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = XQ;
