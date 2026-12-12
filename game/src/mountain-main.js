// mountain-main.js — binds the pass, quest, combat and renderer together:
// keyboard and mouse input, seed controls, and the on-screen refresh.

import { newRun, resolvePackChoice, tryMove } from "./game-state.js";
import { applyChoice, cycleReadiedGear } from "./encounter-combat.js";
import { CREDIT, MOUNTAIN_ART, renderMap, renderOutcome, renderPanel } from "./board-renderer.js";
import { applyShotMode } from "./screenshot-modes.js";

const params = new URLSearchParams(location.search);
let seed = params.get("seed") || "MOUNTAIN-1";
let state = newRun(seed);
const shot = params.get("shot");
if (shot) applyShotMode(state, shot);

const mapEl = document.getElementById("map");
const panelEl = document.getElementById("panel");
const outcomeEl = document.getElementById("outcome");
document.getElementById("art").textContent = MOUNTAIN_ART;
document.getElementById("artcredit").textContent = CREDIT;

function draw() {
  mapEl.innerHTML = renderMap(state);
  panelEl.innerHTML = renderPanel(state);
  outcomeEl.innerHTML = state.finished ? renderOutcome(state) : "";
  outcomeEl.style.display = state.finished ? "block" : "none";
  wirePanel();
}

function restart(nextSeed) {
  seed = nextSeed;
  state = newRun(seed);
  draw();
}

function wirePanel() {
  const nb = document.getElementById("newseed");
  if (nb) nb.addEventListener("click", () => restart("SEED-" + Math.floor(performance.now() % 100000)));
  const ub = document.getElementById("useseed");
  if (ub) ub.addEventListener("click", () => {
    const v = document.getElementById("seedin").value.trim();
    if (v) restart(v.toUpperCase());
  });
  panelEl.querySelectorAll("[data-choice]").forEach((btn) => {
    btn.addEventListener("click", () => pickChoice(Number(btn.getAttribute("data-choice"))));
  });
  panelEl.querySelectorAll("[data-pack]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = btn.getAttribute("data-pack");
      resolvePackChoice(state, v === "leave" ? null : Number(v));
      draw();
    });
  });
}

function pickChoice(n) {
  if (!state.encounter) return;
  applyChoice(state, n);
  draw();
}

const KEYS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
};

document.addEventListener("keydown", (ev) => {
  if (ev.target && ev.target.tagName === "INPUT") return;
  if (ev.key === "r" || ev.key === "R") { restart("SEED-" + Math.floor(performance.now() % 100000)); return; }
  if (state.packChoice && ["0", "1", "2", "3"].includes(ev.key)) {
    resolvePackChoice(state, ev.key === "0" ? null : Number(ev.key) - 1);
    draw();
    ev.preventDefault();
    return;
  }
  if (ev.key === "g" || ev.key === "G") {
    cycleReadiedGear(state);
    draw();
    ev.preventDefault();
    return;
  }
  if (state.encounter && ["1", "2", "3", "4"].includes(ev.key)) {
    pickChoice(Number(ev.key));
    ev.preventDefault();
    return;
  }
  const move = KEYS[ev.key];
  if (move) {
    tryMove(state, move[0], move[1]);
    draw();
    ev.preventDefault();
  }
});

mapEl.addEventListener("click", (ev) => {
  const t = ev.target;
  if (!t.getAttribute || !t.getAttribute("data-x")) return;
  const x = Number(t.getAttribute("data-x")), y = Number(t.getAttribute("data-y"));
  const dx = x - state.player.x, dy = y - state.player.y;
  if (Math.abs(dx) + Math.abs(dy) === 1) {
    tryMove(state, dx, dy);
    draw();
  }
});

window.__mountain = { get state() { return state; }, restart, draw };
draw();
