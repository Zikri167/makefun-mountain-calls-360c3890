// board-renderer.js — draws the ASCII pass and every panel as large,
// high-contrast text, sized so a 1280x720 screenshot stays readable.
// Region names are printed on the map, each region has its own ground
// cover, changed tiles on the way home are outlined in orange, and the
// encounter buttons carry the exact forecast for every choice.

import { GEAR, PASS_H, PASS_W, REGION_H, REGION_LABELS, REGION_NAMES, REGION_W, TILE, regionIndexAt } from "./pass-builder.js";
import { choiceVerdicts, gustLanding, intentFor, readiedGearId, simulateChoice, terrainNote, windAt, windLine } from "./encounter-combat.js";
import { PACK_LIMIT, activeSynergies, swapConsequence, synergyLine } from "./gear-pack.js";
import { outcomeSummary, questStepText } from "./game-state.js";
import { routeInfo } from "./quest-clues.js";

export const CREDIT = "All ASCII art is original, drawn for this game — no external assets.";

// The mountain itself, drawn for the strip under the map and the
// outcome card: peaks, a landslide X, and the gear trail home.
export const MOUNTAIN_ART = [
  "             /\\                         *",
  "        /\\  /  \\          /\\       /\\",
  "       /  \\/ /\\ \\    /\\  /  \\     /  \\  /\\",
  "   /\\ /   / /  \\ \\  /  \\/ /\\ \\   / /\\ \\/  \\",
  "  /  X   / /____\\ \\/   / /  \\ \\_/ /  \\    \\",
  " /____\\/___________\\/___/______\\/___________\\",
  "    @ --k--l--o--a--c--h--> >   home is a changed road",
].join("\n");

const TILE_CLASS = {
  "#": "wall", ".": "floor", "^": "high", ":": "gravel", "*": "ice",
  "%": "crevasse", "+": "gate", "X": "landslide", ">": "exit", "R": "relic",
  "C": "curse", "S": "shortcut",
};

// Tiles the clue route may paint over: plain walking ground. Gates,
// hazards, the exit and the objective keep their own glyphs so the map
// never hides a danger under an arrow.
const ROUTE_PAINTABLE = new Set([TILE.FLOOR, TILE.HIGH, TILE.GRAVEL]);

// Walkable ground cover per region: pines in the switchbacks, ladder
// rungs in the crevasses, wind streaks on the saddle, sun glints on
// Sunspire. Pure decoration — every glyph here is safe to stand on.
// Sparse on purpose: at contact-sheet size dense cover reads as noise
// and buries the glyphs that matter (@, gates, hazards, route arrows).
// A whisper of theme per region, then quiet trail.
const GROUND_COVER = [
  [[",", 7]],                       // Trailhead grass
  [["Y", 8]],                       // Pine Switchbacks
  [["~", 6]],                       // Icefall melt lines
  [[";", 7]],                       // Gravel Shoulder
  [["-", 7]],                       // Wind Saddle streaks
  [["`", 4]],                       // Blackout Basin, sparse
  [["/", 6]],                       // Scree Cathedral shards
  [["=", 7]],                       // Crevasse Ladders rungs
  [["'", 6]],                       // Sunspire glints
];

function groundGlyph(region, x, y) {
  const h = ((x * 73856093) ^ (y * 19349663) ^ (region * 83492791)) >>> 0;
  const roll = h % 100;
  let acc = 0;
  for (const [ch, pct] of GROUND_COVER[region]) {
    acc += pct;
    if (roll < acc) return ch;
  }
  return "·";
}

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
  // The region's name, printed on its top interior row.
  const rx = Math.floor(x / REGION_W), ry = Math.floor(y / REGION_H);
  const region = ry * 3 + rx;
  const label = REGION_LABELS[region];
  const lx = x - (rx * REGION_W + 1);
  if (y === ry * REGION_H + 1 && lx >= 0 && lx < label.length && t === TILE.FLOOR) {
    return { ch: label[lx], cls: "regionlabel" };
  }
  if (t === TILE.FLOOR) return { ch: groundGlyph(region, x, y), cls: "floor d" + region };
  return { ch: t, cls: TILE_CLASS[t] || "floor" };
}

export function renderMap(state) {
  const dark = state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern");
  const route = state.finished ? null : routeInfo(state);
  const changed = new Set((state.pass.changedTiles || []).map((c) => c.x + "," + c.y));
  let html = "";
  for (let y = 0; y < PASS_H; y++) {
    for (let x = 0; x < PASS_W; x++) {
      const g = glyphAt(state, x, y, route);
      const region = regionIndexAt(x, y);
      const dim = dark && Math.abs(x - state.player.x) + Math.abs(y - state.player.y) > 4 && g.ch !== "@";
      const halo = Math.abs(x - state.player.x) + Math.abs(y - state.player.y) === 1;
      const isChanged = changed.has(x + "," + y) && g.ch !== "@";
      const isObjective = !state.quest.objectiveDone && state.quest.target.x === x && state.quest.target.y === y;
      const isExitHome = state.quest.objectiveDone && state.pass.grid[y][x] === TILE.EXIT;
      html += '<span class="t ' + g.cls + (region % 2 ? " alt" : "") + (dim ? " dim" : "") +
        (halo ? " halo" : "") + (isChanged ? " changed" : "") +
        (isObjective || isExitHome ? " objective" : "") +
        '" data-x="' + x + '" data-y="' + y + '">' + g.ch + "</span>";
    }
    html += "\n";
  }
  return html;
}

function bar(value, max, cls) {
  const filled = Math.max(0, Math.round((value / max) * 12));
  return '<span class="bar ' + cls + '">' + "█".repeat(filled) + "░".repeat(12 - filled) + "</span> " + Math.max(0, value) + "/" + max;
}

// The pack at a glance: slots, readied trick, active synergies, and
// whether the clue gear is in hand. Gear is a decision, so it is
// always on screen, not buried in a menu.
function renderPack(state) {
  const readied = readiedGearId(state);
  const slots = state.gear.map((g) =>
    (g === readied ? "▸" : "") + "[" + GEAR[g].glyph + "] " + GEAR[g].name);
  while (slots.length < PACK_LIMIT) slots.push("○ empty slot");
  const needed = state.gear.includes(state.quest.neededGear)
    ? "clue gear carried ✓"
    : "clue: " + GEAR[state.quest.neededGear].name + " needed";
  return '<div class="pack"><div>PACK ' + state.gear.length + "/" + PACK_LIMIT + ": <b>" +
    slots.join(" · ") + '</b></div><div class="synergy">SYNERGY: ' + synergyLine(state.gear) +
    " · " + needed + "</div></div>";
}

// The full-pack decision: what you found, what each swap costs, and
// the leave-it option. Keys 1/2/3 swap, 0 refuses.
function renderPackChoice(state) {
  if (!state.packChoice) return "";
  const offered = state.packChoice.offered;
  const g = GEAR[offered];
  let html = '<div class="packchoice"><div class="pc-title">⚖ PACK FULL — take the ' + g.name + " (" + g.glyph + ")?</div>";
  html += '<div class="pc-row">[' + g.glyph + "] " + g.name + ": " + g.blurb + " · safe against " + g.guards +
    " · trick " + g.trick + "." +
    (offered === state.quest.neededGear ? ' <b class="pc-clue">★ This is the clue gear!</b>' : "") + "</div>";
  state.gear.forEach((carried, i) => {
    const after = state.gear.slice();
    after[i] = offered;
    const synAfter = activeSynergies(after).length;
    const tag = synAfter >= 2 ? "★★ " + synAfter + " synergies"
      : synAfter === 1 ? "★ 1 synergy" : "no synergy left";
    html += '<button class="choice pc-btn" data-pack="' + i + '" type="button">' +
      '<span class="choice-head"><b>' + (i + 1) + " · swap out [" + GEAR[carried].glyph + "] " +
      GEAR[carried].name + '</b><span class="verdict ' + (synAfter >= 2 ? "good" : synAfter === 1 ? "warn" : "bad") +
      '">' + tag + "</span></span>" +
      '<span class="choice-detail">' + swapConsequence(state.gear, i, offered) + ".</span></button>";
  });
  html += '<button class="choice pc-btn" data-pack="leave" type="button">' +
    '<span class="choice-head"><b>0 · leave the ' + g.name + '</b>' +
    '<span class="verdict neutral">keep this pack</span></span>' +
    '<span class="choice-detail">Synergies stay; the ' + g.name + " waits here if you return" +
    (offered === state.quest.neededGear ? " — but the clue asked for it!" : ".") + "</span></button>";
  html += '<div class="pc-row">Tricks: ' +
    state.gear.map((c) => GEAR[c].trick).join(" · ") + " (G readies, key 3 fires).</div></div>";
  return html;
}

// What changed on the way home, counted, with the home route measured
// before and after. Orange outlines on the map mark every changed tile.
function renderChanged(state) {
  if (!state.pass.passChanged) return "";
  let html = '<div class="changedbox"><div class="cb-title">⛰ THE PASS HAS CHANGED — orange outlines = changed tiles</div>';
  html += "<div>" + state.pass.changeNotes.join(" · ") + ".</div>";
  const hr = state.pass.homeRoute;
  if (hr && hr.before && hr.after) {
    html += '<div class="cb-route"><span class="cb-before">OLD ROAD&nbsp; ' + hr.before.seq +
      " · " + hr.before.steps + " steps" +
      (hr.blockedOnOldRoute ? " · ✕ blocked at " + hr.blockedOnOldRoute + " tiles" : "") + "</span><br>" +
      '<span class="cb-now">NEW ROAD&nbsp; ' + hr.after.seq + " · " + hr.after.steps +
      " steps · follow the arrows to Exit (&gt;)</span></div>";
  }
  html += "</div>";
  return html;
}

export function renderPanel(state) {
  const region = state.playerRegion;
  let html = "";
  html += '<div class="title">WHEN THE MOUNTAIN CALLS <span class="subtitle">The ASCII Roguelike</span></div>';
  html += '<div class="stat">SEED <b>' + state.seed + '</b> · TURN <b>' + state.turn + '</b> · REGION <b>' + (region + 1) + "/9 — " + REGION_NAMES[region] + "</b>" + (state.pass.darkRegion === region ? ' <span class="warn">DARK</span>' : "") + "</div>";
  if (!state.encounter) html += '<div class="windstat">' + windLine(state) + "</div>";
  html += '<div class="stat">HP ' + bar(state.player.hp, state.player.maxHp, "hp") + " &nbsp; ENERGY " + bar(state.player.energy, state.player.maxEnergy, "en") + "</div>";
  html += '<div class="quest"><div class="qname">QUEST: ' + state.quest.name + "</div>";
  // During a fight the clue steps aside for the choices; the quest
  // name, next step and route stay. Full clue shows outside combat.
  if (!state.encounter) html += '<div class="clue">' + state.quest.clue + "</div>";
  html += '<div class="step">NEXT: ' + questStepText(state.quest, state) + "</div>";
  // Mid-fight the route line yields its space to the four choices;
  // the arrows on the map still show the way.
  const route = state.finished || state.encounter ? null : routeInfo(state);
  if (route) html += '<div class="route">' + route.line + "</div>";
  html += "</div>";
  html += renderPack(state);
  if (state.justFoundGear && !state.encounter && !state.packChoice) {
    html += '<div class="found">★ FOUND: ' + GEAR[state.justFoundGear].name + " — safe against " + GEAR[state.justFoundGear].guards + "!</div>";
  }
  html += renderPackChoice(state);
  if (!state.encounter) html += renderChanged(state);
  html += renderEncounter(state);
  if (!state.encounter) {
    html += '<div class="legend"><b>@</b> you · <b>arrows</b> clue route · <b>+</b> gate · <b>S</b> shortcut · <b>orange</b> changed · <b>^</b> high <b>:</b> gravel <b>*</b> ice <b>%</b> crevasse <b>X</b> landslide <b>&gt;</b> exit</div>';
  }
  // No log wall mid-fight: the verdict tags already say what matters.
  if (!state.encounter) {
    const logLines = state.packChoice ? 1 : 3;
    html += '<div class="log">' + state.log.slice(0, logLines).map((l) => "<div>» " + l + "</div>").join("") + "</div>";
  }
  html += '<div class="controls">Move Arrows/WASD/click · Fight 1·2·3·4, G ready · Pack 1·2·3/0 · R seed.</div>';
  if (!state.encounter && !state.packChoice) {
    html += '<div class="seedrow"><button id="newseed" type="button">New seed</button> <input id="seedin" size="10" placeholder="seed"> <button id="useseed" type="button">Use seed</button></div>';
  }
  html += '<div class="credits">' + CREDIT + " make.fun bounty entry.</div>";
  return html;
}

// One forecast chip: label, before→after, coloured by who it helps.
function chip(label, before, after, goodWhenDown) {
  const delta = after - before;
  const tone = delta === 0 ? "flat" : (delta < 0) === goodWhenDown ? "good" : "bad";
  return '<span class="chip ' + tone + '">' + label + " " + before + "→" + after + "</span>";
}

export function renderEncounter(state) {
  if (!state.encounter) return "";
  const enemy = state.pass.enemies.find((e) => e.id === state.encounter.enemyId);
  if (!enemy) return "";
  const intent = intentFor(enemy, state.turn);
  const wind = windAt(state.turn);
  const verdicts = choiceVerdicts(state, enemy);
  let html = '<div class="encounter">';
  html += '<div class="enc-title">⚔ ' + enemy.name + " (" + enemy.glyph + ") blocks the trail!</div>";
  html += '<div class="enc-row">FOE HP ' + bar(enemy.hp, enemy.maxHp, "ehp") +
    ' &nbsp;<span class="poiseline">POISE ' + bar(enemy.poise, enemy.maxPoise, "poise") + "</span></div>";
  html += '<div class="enc-sub">Break poise: +4 dmg, intent cancelled · you: ' +
    terrainNote(state.pass, state.player.x, state.player.y) +
    " · foe: " + terrainNote(state.pass, enemy.x, enemy.y) + "</div>";
  // The stakes, in one loud line: what happens if the intent lands,
  // including where the gust would throw you and what that landing
  // costs without the right gear in the pack.
  let stakes = "";
  if (intent.id === "wind" || intent.id === "charge") {
    const landing = gustLanding(state);
    stakes = landing.blocked
      ? " · gust " + wind.name + " has nowhere to throw you"
      : " · gust throws you " + wind.name + " onto " + terrainNote(state.pass, landing.x, landing.y) +
        (landing.cost > 0 ? " (+" + landing.cost + " — wrong gear!)" : " (your gear saves you)");
  }
  html += '<div class="intent">⚠ NEXT: ' + intent.label + stakes +
    '<div class="then">' + windLine(state) + " · then " +
    intentFor(enemy, state.turn + 1).label.split(" — ")[0] + "</div></div>";
  for (const n of [1, 2, 3, 4]) {
    const f = simulateChoice(state, enemy, n);
    const v = verdicts[n - 1];
    html += '<button class="choice" data-choice="' + n + '" type="button">' +
      '<span class="choice-head"><b>' + n + " · " + f.title + '</b>' +
      '<span class="verdict ' + v.tone + '">' + v.tag + "</span></span>" +
      '<span class="choice-detail">' + f.detail + "</span>";
    if (f.blocked) {
      html += '<span class="chips"><span class="chip bad">' + f.blocked + "</span></span>";
    } else {
      html += '<span class="chips">' +
        chip("FOE", f.foeHpBefore, f.foeHpAfter, true) +
        (f.broke
          ? '<span class="chip good">POISE BREAK +4</span>'
          : chip("POISE", f.poiseBefore, f.poiseAfter, true)) +
        chip("YOU", f.playerHpBefore, f.playerHpAfter, false) +
        chip("⚡", f.energyBefore, f.energyAfter, false) +
        '<span class="chip flat">' + f.moveNote.replace(" onto ", " → ").replace(/ \(.\)/g, "") +
        (/cancelled|guards|defeated/.test(f.intentNote) ? " · " + f.intentNote : "") + "</span></span>";
    }
    html += "</button>";
  }
  html += '<div class="tradeoff">Every number exact — wind, terrain, gear, poise counted. Retreat (move away): foe +2 HP/+2 poise.</div>';
  html += "</div>";
  return html;
}

export function renderOutcome(state) {
  const s = outcomeSummary(state);
  const hr = s.homeRoute;
  return '<div class="outcome"><pre class="out-art">' + MOUNTAIN_ART + "</pre>" +
    '<div class="out-title">' + s.outcome + "</div>" +
    "<div>Quest: " + s.quest + " — " + (s.questDone ? "objective done" : "objective not reached") + "</div>" +
    "<div>Farthest region: " + s.farthest + " · Turns: " + s.turns + " · Enemies defeated: " + s.kills + "</div>" +
    "<div>Pack carried home: " + s.gear + "</div>" +
    "<div>Synergies: " + s.synergies + "</div>" +
    (hr && hr.before && hr.after
      ? "<div>Home route changed: regions " + hr.before.seq + " (" + hr.before.steps + " steps) → " +
        hr.after.seq + " (" + hr.after.steps + " steps), old road blocked at " + (hr.blockedOnOldRoute || 0) + " tiles</div>"
      : "") +
    "<div>Seed: " + s.seed + " — same seed, same mountain. Press R for a new run.</div>" +
    '<div class="credits">' + CREDIT + ' Made for the make.fun bounty “When the Mountain Calls”.</div></div>';
}
