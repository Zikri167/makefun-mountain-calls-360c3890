// board-renderer.js — draws the ASCII pass and every panel as large,
// high-contrast text, sized so a 1280x720 screenshot stays readable.

import { GEAR, PASS_H, PASS_W, REGION_H, REGION_NAMES, REGION_W, TILE, regionIndexAt } from "./pass-builder.js";
import { bracePlan, gearTrickLabel, intentFor, strikeDamage, terrainNote, windConsequence, windLine } from "./encounter-combat.js";
import { outcomeSummary, questStepText } from "./game-state.js";
import { routeInfo } from "./quest-clues.js";

const TILE_CLASS = {
  "#": "wall", ".": "floor", "^": "high", ":": "gravel", "*": "ice",
  "%": "crevasse", "+": "gate", "X": "landslide", ">": "exit", "R": "relic", "C": "curse",
};

// Tiles the clue route may paint over: plain walking ground. Gates,
// hazards, the exit and the objective keep their own glyphs so the map
// never hides a danger under an arrow.
const ROUTE_PAINTABLE = new Set([TILE.FLOOR, TILE.HIGH, TILE.GRAVEL]);

function glyphAt(state, x, y, route) {
  if (state.player.x === x && state.player.y === y) return { ch: "@", cls: "player" };
  const foe = state.pass.enemies.find((e) => e.alive && e.x === x && e.y === y);
  if (foe) return { ch: foe.glyph, cls: foe.isBeast ? "beast" : "enemy" };
  for (const id of Object.keys(GEAR)) {
    const s = state.pass.gearSpots[id];
    if (!s.taken && s.x === x && s.y === y) return { ch: GEAR[id].glyph, cls: "gear" };
  }
  const t = state.pass.grid[y][x];
  if (route && route.gate && route.gate.x === x && route.gate.y === y) {
    return { ch: "+", cls: "routegate" };
  }
  if (route && ROUTE_PAINTABLE.has(t)) {
    const arrow = route.arrows.get(x + "," + y);
    if (arrow) return { ch: arrow, cls: "route" };
  }
  // Each region carries its number in its top-left corner, printed on
  // the map itself so the clue's "Region 9" can be found at a glance.
  const rx = Math.floor(x / REGION_W), ry = Math.floor(y / REGION_H);
  if (x === rx * REGION_W + 1 && y === ry * REGION_H + 1) {
    return { ch: String(ry * 3 + rx + 1), cls: "regionnum" };
  }
  // Open trail is a faint middle dot, not a full stop: the floor reads
  // as ground, and the tactical symbols stand out against it.
  if (t === TILE.FLOOR) return { ch: "·", cls: "floor" };
  return { ch: t, cls: TILE_CLASS[t] || "floor" };
}

export function renderMap(state) {
  const dark = state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern");
  const route = state.finished ? null : routeInfo(state);
  let html = "";
  for (let y = 0; y < PASS_H; y++) {
    for (let x = 0; x < PASS_W; x++) {
      const g = glyphAt(state, x, y, route);
      const region = regionIndexAt(x, y);
      const dim = dark && Math.abs(x - state.player.x) + Math.abs(y - state.player.y) > 4 && g.ch !== "@";
      // A warm halo on the tiles around the player makes @ impossible
      // to lose in the noise of the pass.
      const halo = Math.abs(x - state.player.x) + Math.abs(y - state.player.y) === 1;
      html += '<span class="t ' + g.cls + (region % 2 ? " alt" : "") + (dim ? " dim" : "") + (halo ? " halo" : "") + '" data-x="' + x + '" data-y="' + y + '">' + g.ch + "</span>";
    }
    html += "\n";
  }
  return html;
}

function bar(value, max, cls) {
  const filled = Math.max(0, Math.round((value / max) * 12));
  return '<span class="bar ' + cls + '">' + "█".repeat(filled) + "░".repeat(12 - filled) + "</span> " + Math.max(0, value) + "/" + max;
}

export function renderPanel(state) {
  const region = state.playerRegion;
  const carried = state.gear.length ? state.gear.map((g) => GEAR[g].name + " (" + GEAR[g].glyph + ")").join(", ") : "none yet";
  const needed = state.gear.includes(state.quest.neededGear) ? "carried ✓" : GEAR[state.quest.neededGear].name + " — still needed";
  let html = "";
  html += '<div class="title">WHEN THE MOUNTAIN CALLS <span class="subtitle">The ASCII Roguelike</span></div>';
  html += '<div class="stat">SEED <b>' + state.seed + '</b> · TURN <b>' + state.turn + '</b> · REGION <b>' + (region + 1) + "/9 — " + REGION_NAMES[region] + "</b>" + (state.pass.darkRegion === region ? ' <span class="warn">DARK</span>' : "") + "</div>";
  // Outside a fight the wind sits in the main panel; inside one, the
  // encounter's wind box carries the same line with its consequences.
  if (!state.encounter) html += '<div class="windstat">' + windLine(state) + "</div>";
  html += '<div class="stat">HP ' + bar(state.player.hp, state.player.maxHp, "hp") + " &nbsp; ENERGY " + bar(state.player.energy, state.player.maxEnergy, "en") + "</div>";
  html += '<div class="quest"><div class="qname">QUEST: ' + state.quest.name + "</div>";
  html += '<div class="clue">' + state.quest.clue + "</div>";
  html += '<div class="step">NEXT: ' + questStepText(state.quest, state) + "</div>";
  const route = state.finished ? null : routeInfo(state);
  if (route) html += '<div class="route">' + route.line + "</div>";
  html += "</div>";
  html += '<div class="stat">GEAR CARRIED: <b>' + carried + "</b></div>";
  html += '<div class="stat">CLUE GEAR: <b>' + needed + "</b></div>";
  if (state.justFoundGear) html += '<div class="found">★ FOUND: ' + GEAR[state.justFoundGear].name + " — safe against " + GEAR[state.justFoundGear].guards + "!</div>";
  if (state.banner) html += '<div class="banner">' + state.banner + "</div>";
  html += renderEncounter(state);
  // While a fight is open the panel gives its room to the choices: the map
  // key steps aside and the log keeps only its newest lines, so all three
  // tactical options and the retreat note stay on screen at 720px tall.
  if (!state.encounter) {
    html += '<div class="regions">PASS MAP — regions: 1 Trailhead · 2 Pines · 3 Icefall / 4 Gravel · 5 Saddle · 6 Blackout / 7 Scree · 8 Crevasse · 9 Sunspire. Numbers sit in each region corner; gates are +.</div>';
    html += '<div class="legend">@ you (glowing) · →↓←↑ clue route · w/g/t/W/B foes · k Crampons · l Lantern · o Rope · ^ high · : gravel · * ice · % crevasse · X landslide · &gt; exit</div>';
  }
  const logLines = state.encounter ? 1 : 3;
  html += '<div class="log">' + state.log.slice(0, logLines).map((l) => "<div>» " + l + "</div>").join("") + "</div>";
  html += '<div class="controls">Move: Arrows / WASD / click a tile · Encounter: keys 1 · 2 · 3 · R = new seed.</div>';
  if (!state.encounter) {
    html += '<div class="seedrow"><button id="newseed" type="button">New seed</button> <input id="seedin" size="10" placeholder="seed"> <button id="useseed" type="button">Use seed</button></div>';
  }
  html += '<div class="credits">All ASCII art is original, drawn for this game — no external assets. Made for the make.fun bounty “When the Mountain Calls”.</div>';
  return html;
}

export function renderEncounter(state) {
  if (!state.encounter) return "";
  const enemy = state.pass.enemies.find((e) => e.id === state.encounter.enemyId);
  if (!enemy) return "";
  const intent = intentFor(enemy, state.turn);
  const nextIntent = intentFor(enemy, state.turn + 1);
  const strike = strikeDamage(state, enemy);
  const brace = bracePlan(state, enemy);
  let html = '<div class="encounter">';
  html += '<div class="enc-title">⚔ ENCOUNTER — ' + enemy.name + " (" + enemy.glyph + ")</div>";
  html += '<div class="enc-row">Enemy HP ' + bar(enemy.hp, enemy.maxHp, "ehp") + " · You: HP " + Math.max(0, state.player.hp) + "/" + state.player.maxHp + " · Energy " + state.player.energy + "/" + state.player.maxEnergy + "</div>";
  html += '<div class="intent">ENEMY INTENT NEXT: <b>' + intent.label + '</b><div class="then">Then: ' + nextIntent.label + " · Intent cycles Strike → Charge → Guard → Wind.</div></div>";
  html += '<div class="windbox">' + windLine(state) + "<br>" + windConsequence(state, enemy) + "</div>";
  html += '<div class="enc-row">Ground — you: ' + terrainNote(state.pass, state.player.x, state.player.y) + " · enemy: " + terrainNote(state.pass, enemy.x, enemy.y) + "</div>";
  html += '<button class="choice" data-choice="1" type="button"><b>1 · DIRECT STRIKE</b> — ' + strike.dmg + " damage" +
    (strike.windNote ? " (" + strike.windNote + ")" : "") +
    (strike.dark ? " (darkness spoils your aim)" : "") +
    ", then take the full intent" +
    (intent.id === "charge" || intent.id === "wind" ? " + gust" : "") + ".</button>";
  html += '<button class="choice" data-choice="2" type="button"><b>2 · TAKE TERRAIN &amp; BRACE</b> — ' + brace.label + ".</button>";
  html += '<button class="choice" data-choice="3" type="button"><b>3 · GEAR TRICK</b> — ' + gearTrickLabel(state) + ".</button>";
  html += '<div class="tradeoff">Trade-off: Strike hits hardest but eats intent + gust · Brace halves it, holds ground, banks energy · Gear Trick spends 3 energy to deny the intent. The wind turns every 3 turns — so does the best choice.</div>';
  html += '<div class="enc-row">Or move away to retreat — the enemy recovers +2 HP.</div>';
  html += "</div>";
  return html;
}

export function renderOutcome(state) {
  const s = outcomeSummary(state);
  return '<div class="outcome"><div class="out-title">' + s.outcome + "</div>" +
    "<div>Quest: " + s.quest + " — " + (s.questDone ? "objective done" : "objective not reached") + "</div>" +
    "<div>Farthest region: " + s.farthest + "</div>" +
    "<div>Turns taken: " + s.turns + " · Enemies defeated: " + s.kills + "</div>" +
    "<div>Gear carried: " + s.gear + "</div>" +
    "<div>Seed: " + s.seed + " — same seed, same mountain. Press R for a new run.</div>" +
    '<div class="credits">All ASCII art is original, drawn for this game — no external assets. Made for the make.fun bounty “When the Mountain Calls”.</div></div>';
}
