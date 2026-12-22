/*
 * engine-worker.js - runs the XQWLight search off the main thread.
 * Copyright (C) 2026 Zer0 Software Studio Inc. GPL-3.0-or-later.
 */
"use strict";
importScripts("../vendor/xqwlight/book.js", "../vendor/xqwlight/position.js",
  "../vendor/xqwlight/search.js", "game.js");

self.onmessage = function (e) {
  var d = e.data;
  try {
    var mv = XQ.bestMove(d.moves, d.level, d.fen);
    self.postMessage({ id: d.id, mv: mv });
  } catch (err) {
    self.postMessage({ id: d.id, error: String(err && err.message || err) });
  }
};
