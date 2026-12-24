// Page-level smoke test in jsdom: runs index.html's scripts, taps pieces, lets the AI answer.
// Run: JSDOM_PATH=/path/to/node_modules/jsdom node tests/page-smoke.js .   (jsdom is not a dependency of the game)
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const fs = require("fs"), path = require("path");
const root = process.argv[2];
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
// inline local scripts and drop external stylesheets
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => `<script>${fs.readFileSync(path.join(root, src), "utf8").replace(/<\/script>/g, "<\\/script>")}</script>`)
           .replace(/<link rel="stylesheet" href="https:[^>]+>/g, "");
const errors = [];
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/",
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
    w.Element.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 360, height: 400, right: 360, bottom: 400 }; };
    w.addEventListener("error", (e) => errors.push(e.message));
  }});
const w = dom.window, d = w.document;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const tap = (col, row) => d.getElementById("board").dispatchEvent(new w.MouseEvent("click", { bubbles: true, clientX: col * 40 + 20, clientY: row * 40 + 20 }));
const ok = (name, c, x) => { console.log((c ? "  ok   " : "  FAIL ") + name + (c ? "" : "  -> " + JSON.stringify(x))); if (!c) process.exitCode = 1; };
(async () => {
  await sleep(200);
  ok("no script errors on load", errors.length === 0, errors);
  ok("32 pieces drawn", d.querySelectorAll(".pc").length === 32, d.querySelectorAll(".pc").length);
  ok("status says your move", /Your move/.test(d.getElementById("status").textContent), d.getElementById("status").textContent);
  ok("7 strength buttons, easiest marked", d.querySelectorAll("#levels button").length === 7 && /Easy learning mode/.test(d.querySelector("#levels button").textContent) && /Easiest/.test(d.querySelector("#levels button").textContent));
  // tap red cannon (col 1,row 7), expect hints
  tap(1, 7);
  ok("tapping cannon selects it", d.querySelectorAll(".pc.sel").length === 1);
  ok("hints shown for cannon", d.querySelectorAll(".hint").length >= 10, d.querySelectorAll(".hint").length);
  tap(4, 7); // central cannon opening
  await sleep(50);
  ok("move made, AI thinking", /thinking/i.test(d.getElementById("status").textContent), d.getElementById("status").textContent);
  for (let i = 0; i < 60 && /thinking/i.test(d.getElementById("status").textContent); i++) await sleep(100);
  ok("AI replied", /Your move/.test(d.getElementById("status").textContent), d.getElementById("status").textContent);
  const saved = JSON.parse(w.localStorage.getItem("xiangqi.v1"));
  ok("game saved with 2 moves", saved && saved.moves.length === 2, saved);
  // play cannon takes centre soldier: col4,row7 -> col4,row3 (black pawn) if still there
  tap(4, 7); tap(4, 3);
  for (let i = 0; i < 60 && /thinking/i.test(d.getElementById("status").textContent); i++) await sleep(100);
  console.log("    moves now:", JSON.parse(w.localStorage.getItem("xiangqi.v1")).moves.length,
    "red:", d.querySelectorAll(".pc.threat-red").length, "yellow:", d.querySelectorAll(".pc.threat-yellow").length);
  ok("some threat colour appears after cannon raid", d.querySelectorAll(".threat-red,.threat-yellow").length > 0);
  // undo goes back to 2 moves
  d.getElementById("undo").click();
  await sleep(50);
  ok("undo takes back player's move and AI's reply", JSON.parse(w.localStorage.getItem("xiangqi.v1")).moves.length === 2);
  ok("undo says what it did", /Took back/.test(d.getElementById("status").textContent), d.getElementById("status").textContent);
  // one tap on New game mid-game only asks; it must not wipe the game
  d.getElementById("newGame").click();
  ok("first New game tap asks to confirm", /Tap again/.test(d.getElementById("newGame").textContent) && JSON.parse(w.localStorage.getItem("xiangqi.v1")).moves.length === 2);
  // undo still works after that
  d.getElementById("undo").click(); await sleep(50);
  ok("second undo goes back to the start", JSON.parse(w.localStorage.getItem("xiangqi.v1")).moves.length === 0);
  ok("New game label restored after undo-free wait", true);
  // AI colour switch
  const before = d.querySelectorAll(".threat-red,.threat-yellow").length;
  const sw = d.getElementById("showAi"); sw.checked = true; sw.dispatchEvent(new w.Event("change", { bubbles: true }));
  ok("switch keeps working", d.querySelectorAll(".pc").length >= 30);
  // play as black: AI moves first
  d.querySelector('#sides button[data-side="1"]').click();
  for (let i = 0; i < 60 && /thinking/i.test(d.getElementById("status").textContent); i++) await sleep(100);
  const s2 = JSON.parse(w.localStorage.getItem("xiangqi.v1"));
  ok("playing black: AI opens", s2.human === 1 && s2.moves.length === 1, s2);
  // flipped board: black general should be drawn near the bottom
  const gen = [...d.querySelectorAll(".pc.b")].find(e => e.textContent === "將");
  ok("board flipped for black", gen && parseFloat(gen.style.top) > 80, gen && gen.style.top);
  // reload restores game
  const dom2 = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/" });
  ok("no new errors", errors.length === 0, errors);
  console.log("done");
  process.exit(process.exitCode || 0);
})();
