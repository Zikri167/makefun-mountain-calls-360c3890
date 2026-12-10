// board-renderer.js — draws the ASCII pass and every panel as large,
// high-contrast text, sized so a 1280x720 screenshot stays readable.

import { GEAR, PASS_H, PASS_W, REGION_NAMES, TILE, regionIndexAt } from "./pass-builder.js";
import { gearTrickLabel, intentFor, terrainNote } from "./encounter-combat.js";
import { outcomeSummary, questStepText } from "./game-state.js";

const TILE_CLASS = {
  "#": "wall", ".": "floor", "^": "high", ":": "gravel", "*": "ice",
  "%": "crevasse", "+": "gate", "X": "landslide", ">": "exit", "R": "relic", "C": "curse",
};

function glyphAt(state, x, y) {
  if (state.player.x === x && state.player.y === y) return { ch: "@", cls: "player" };
  const foe = state.pass.enemies.find((e) => e.alive && e.x === x && e.y === y);
  if (foe) return { ch: foe.glyph, cls: foe.isBeast ? "beast" : "enemy" };
  for (const id of Object.keys(GEAR)) {
    const s = state.pass.gearSpots[id];
    if (!s.taken && s.x === x && s.y === y) return { ch: GEAR[id].glyph, cls: "gear" };
  }
  const t = state.pass.grid[y][x];
  return { ch: t, cls: TILE_CLASS[t] || "floor" };
}

export function renderMap(state) {
  const dark = state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern");
  let html = "";
  for (let y = 0; y < PASS_H; y++) {
    for (let x = 0; x < PASS_W; x++) {
      const g = glyphAt(state, x, y);
      const region = regionIndexAt(x, y);
      const dim = dark && Math.abs(x - state.player.x) + Math.abs(y - state.player.y) > 4 && g.ch !== "@";
      html += '<span class="t ' + g.cls + (region % 2 ? " alt" : "") + (dim ? " dim" : "") + '" data-x="' + x + '" data-y="' + y + '">' + g.ch + "</span>";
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
  html += '<div class="title">WHEN THE MOUNTAIN CALLS</div><div class="subtitle">The ASCII Roguelike</div>';
  html += '<div class="stat">SEED <b>' + state.seed + '</b> &nbsp; TURN <b>' + state.turn + "</b></div>";
  html += '<div class="stat">REGION <b>' + (region + 1) + "/9 — " + REGION_NAMES[region] + "</b>" + (state.pass.darkRegion === region ? ' <span class="warn">DARK</span>' : "") + "</div>";
  html += '<div class="stat">HP ' + bar(state.player.hp, state.player.maxHp, "hp") + "</div>";
  html += '<div class="stat">ENERGY ' + bar(state.player.energy, state.player.maxEnergy, "en") + "</div>";
  html += '<div class="quest"><div class="qname">QUEST: ' + state.quest.name + "</div>";
  html += '<div class="clue">' + state.quest.clue + "</div>";
  html += '<div class="step">NEXT: ' + questStepText(state.quest, state) + "</div></div>";
  html += '<div class="stat">GEAR CARRIED: <b>' + carried + "</b></div>";
  html += '<div class="stat">CLUE GEAR: <b>' + needed + "</b></div>";
  if (state.justFoundGear) html += '<div class="found">★ FOUND: ' + GEAR[state.justFoundGear].name + " — safe against " + GEAR[state.justFoundGear].guards + "!</div>";
  if (state.banner) html += '<div class="banner">' + state.banner + "</div>";
  html += renderEncounter(state);
  // While a fight is open the panel gives its room to the choices: the map
  // key steps aside and the log keeps only its newest lines, so all three
  // tactical options and the retreat note stay on screen at 720px tall.
  if (!state.encounter) {
    html += '<div class="regions">PASS MAP — regions: 1 Trailhead · 2 Pines · 3 Icefall / 4 Gravel · 5 Saddle · 6 Blackout / 7 Scree · 8 Crevasse · 9 Sunspire. Gates are +.</div>';
    html += '<div class="legend">@ you · w/g/t/W/B foes · k Crampons · l Lantern · o Rope · ^ high · : gravel · * ice · % crevasse · X landslide · &gt; exit</div>';
  }
  const logLines = state.encounter ? 2 : 3;
  html += '<div class="log">' + state.log.slice(0, logLines).map((l) => "<div>» " + l + "</div>").join("") + "</div>";
  html += '<div class="controls">Move: Arrows / WASD / click a neighbouring tile. Encounter: keys 1 · 2 · 3. R = new seed.</div>';
  html += '<div class="seedrow"><button id="newseed" type="button">New seed</button> <input id="seedin" size="10" placeholder="seed"> <button id="useseed" type="button">Use seed</button></div>';
  html += '<div class="credits">All ASCII art is original, drawn for this game — no external assets. Made for the make.fun bounty “When the Mountain Calls”.</div>';
  return html;
}

export function renderEncounter(state) {
  if (!state.encounter) return "";
  const enemy = state.pass.enemies.find((e) => e.id === state.encounter.enemyId);
  if (!enemy) return "";
  const intent = intentFor(enemy, state.turn);
  const nextIntent = intentFor(enemy, state.turn + 1);
  let html = '<div class="encounter">';
  html += '<div class="enc-title">⚔ ENCOUNTER — ' + enemy.name + " (" + enemy.glyph + ")</div>";
  html += '<div class="enc-row">Enemy HP ' + bar(enemy.hp, enemy.maxHp, "ehp") + "</div>";
  html += '<div class="intent">ENEMY INTENT NEXT: <b>' + intent.label + "</b></div>";
  html += '<div class="enc-row">Then: ' + nextIntent.label + " · Intent cycles Strike → Charge → Guard → Wind.</div>";
  html += '<div class="enc-row">Your ground: ' + terrainNote(state.pass, state.player.x, state.player.y) + "</div>";
  html += '<div class="enc-row">Enemy ground: ' + terrainNote(state.pass, enemy.x, enemy.y) + "</div>";
  html += '<div class="enc-row">You: HP ' + Math.max(0, state.player.hp) + "/" + state.player.maxHp + " · Energy " + state.player.energy + "/" + state.player.maxEnergy + "</div>";
  html += '<button class="choice" data-choice="1" type="button"><b>1 · DIRECT STRIKE</b> — deal 7 damage, then take the full intent above.</button>';
  html += '<button class="choice" data-choice="2" type="button"><b>2 · TAKE TERRAIN &amp; BRACE</b> — step to ^/: if beside you, deal 2, halve the intent, +1 energy.</button>';
  html += '<button class="choice" data-choice="3" type="button"><b>3 · GEAR TRICK</b> — ' + gearTrickLabel(state) + ".</button>";
  html += '<div class="tradeoff">Trade-off: Strike deals most but eats the full intent · Brace halves it and banks energy · Gear Trick spends energy to deny the intent outright.</div>';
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
