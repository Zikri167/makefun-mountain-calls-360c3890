// game-state.js — the run itself: player, movement, hazards, enemy turns,
// the changing pass on the way home, and win/lose outcomes.

import { makeRng } from "./seeded-rng.js";
import { ALL_GEAR_IDS, GEAR, PASS_H, PASS_W, REGION_NAMES, TILE, buildPass, findPath, findPathTiles, isWalkable, regionIndexAt, tileAt } from "./pass-builder.js";
import { PACK_LIMIT, activeSynergies } from "./gear-pack.js";
import { buildQuest, questStepText } from "./quest-clues.js";
import { adjacentEnemy, startEncounter } from "./encounter-combat.js";

export function newRun(seed) {
  const pass = buildPass(seed);
  const quest = buildQuest(pass);
  const state = {
    seed, pass, quest,
    player: { x: pass.start.x, y: pass.start.y, hp: 30, maxHp: 30, energy: 6, maxEnergy: 10 },
    gear: [], readiedGear: null, packChoice: null,
    turn: 0, kills: 0, farthestRegion: 0,
    carryingRelic: false, encounter: null, finished: false, won: false,
    banner: null, justFoundGear: null,
    log: ["The mountain calls. Read the clue, find the gear, come home alive."],
  };
  Object.defineProperty(state, "playerRegion", { get() { return regionIndexAt(state.player.x, state.player.y); } });
  state.onObjectiveDone = (msg) => completeObjective(state, msg);
  state.afterPlayerTurn = () => afterPlayerTurn(state);
  return state;
}

export function completeObjective(state, msg) {
  if (state.quest.objectiveDone) return;
  state.quest.objectiveDone = true;
  state.log.unshift(msg + " Now get home — but the pass is changing...");
  changePassForReturn(state);
}

// The walk home is a different mountain. Every tile that changes is
// recorded in pass.changedTiles so the renderer can outline it in
// orange, and the home route is measured before and after so the panel
// can say exactly how the way back differs from the way in.
function homeRouteMeasure(state) {
  const exit = { x: state.pass.start.x - 1, y: state.pass.start.y };
  const tiles = findPathTiles(state.pass, state.player, exit, state.gear)
    || findPathTiles(state.pass, state.player, exit, ALL_GEAR_IDS);
  if (!tiles) return null;
  const seq = [];
  for (const t of tiles) {
    const r = regionIndexAt(t.x, t.y) + 1;
    if (seq[seq.length - 1] !== r) seq.push(r);
  }
  return { steps: tiles.length - 1, seq: seq.join("→"), tiles };
}

export function changePassForReturn(state) {
  const pass = state.pass;
  if (pass.passChanged) return;
  pass.passChanged = true;
  const rng = makeRng("return:" + state.seed);
  const notes = [];
  const changed = [];
  const before = homeRouteMeasure(state);
  // Landslides: block some floor tiles, keeping a walkable route home
  // with the gear actually in the pack (an Ice Axe climbs them, so an
  // axe carrier sees fewer true blockages).
  let placed = 0;
  // First, bury the road you actually came by: landslides on the old
  // home route itself, so the way back cannot simply retrace it.
  if (before) {
    const onRoute = rng.shuffle(before.tiles.filter((t) =>
      pass.grid[t.y][t.x] === TILE.FLOOR &&
      Math.abs(t.x - state.player.x) + Math.abs(t.y - state.player.y) > 5));
    for (const t of onRoute) {
      if (placed >= 4) break;
      pass.grid[t.y][t.x] = TILE.LANDSLIDE;
      if (findPath(pass, state.player, pass.start, state.gear) < 0) {
        pass.grid[t.y][t.x] = TILE.FLOOR;
      } else { placed++; changed.push({ x: t.x, y: t.y, kind: "landslide on old route" }); }
    }
  }
  for (let tries = 0; tries < 400 && placed < 9; tries++) {
    const x = rng.int(2, PASS_W - 3), y = rng.int(2, PASS_H - 3);
    if (pass.grid[y][x] !== TILE.FLOOR) continue;
    if (Math.abs(x - state.player.x) + Math.abs(y - state.player.y) < 4) continue;
    pass.grid[y][x] = TILE.LANDSLIDE;
    if (findPath(pass, state.player, pass.start, state.gear) < 0) {
      pass.grid[y][x] = TILE.FLOOR;
    } else { placed++; changed.push({ x, y, kind: "landslide" }); }
  }
  notes.push(placed + " landslides (X) block old trails");
  // A gate moves: seal one gate with rubble, open a fresh gap nearby.
  // If sealing it would strand the player, the mountain keeps it.
  const gate = pass.gates[rng.int(0, pass.gates.length - 1)];
  const oldGate = { x: gate.x, y: gate.y };
  pass.grid[gate.y][gate.x] = TILE.LANDSLIDE;
  let moved = false;
  for (let d = 2; d < 8 && !moved; d++) {
    for (const [nx, ny] of [[gate.x + d, gate.y], [gate.x - d, gate.y], [gate.x, gate.y + d], [gate.x, gate.y - d]]) {
      if (nx > 0 && ny > 0 && nx < PASS_W - 1 && ny < PASS_H - 1 && pass.grid[ny][nx] === TILE.WALL) {
        pass.grid[ny][nx] = TILE.GATE;
        gate.x = nx; gate.y = ny; moved = true; break;
      }
    }
  }
  if (!moved || findPath(pass, state.player, pass.start, state.gear) < 0) {
    if (moved) pass.grid[gate.y][gate.x] = TILE.WALL;
    pass.grid[oldGate.y][oldGate.x] = TILE.GATE;
    gate.x = oldGate.x; gate.y = oldGate.y;
    notes.push("a gate (+) groans but holds its gap");
  } else {
    changed.push({ x: oldGate.x, y: oldGate.y, kind: "sealed gate" });
    changed.push({ x: gate.x, y: gate.y, kind: "moved gate" });
    notes.push("one gate (+) sealed with rubble, reopened at a new gap");
  }
  // Fresh ice spreads.
  let ice = 0;
  for (let tries = 0; tries < 200 && ice < 8; tries++) {
    const x = rng.int(2, PASS_W - 3), y = rng.int(2, PASS_H - 3);
    if (pass.grid[y][x] === TILE.FLOOR) {
      pass.grid[y][x] = TILE.ICE; ice++;
      changed.push({ x, y, kind: "fresh ice" });
    }
  }
  notes.push("fresh ice (*) spreads across the trail");
  // A rockfall cracks a shortcut (S) through a region border that was
  // solid rock on the way in. Candidates are tried for real: the one
  // that most shortens the measured route home is the one that opens.
  let shortcut = null;
  const exitTile = { x: pass.start.x - 1, y: pass.start.y };
  const homeSteps = () => {
    const tiles = findPathTiles(pass, state.player, exitTile, state.gear)
      || findPathTiles(pass, state.player, exitTile, ALL_GEAR_IDS);
    return tiles ? tiles.length - 1 : Infinity;
  };
  let bestSteps = homeSteps();
  const candidates = [];
  for (let y = 2; y < PASS_H - 2; y++) {
    for (let x = 2; x < PASS_W - 2; x++) {
      if (!(x % 18 === 0 || y % 12 === 0) || pass.grid[y][x] !== TILE.WALL) continue;
      const sides = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
        .filter(([sx, sy]) => isWalkable(pass, sx, sy, ALL_GEAR_IDS));
      const regions = new Set(sides.map(([sx, sy]) => regionIndexAt(sx, sy)));
      if (sides.length >= 2 && regions.size >= 2) candidates.push({ x, y });
    }
  }
  for (const c of rng.shuffle(candidates)) {
    pass.grid[c.y][c.x] = TILE.SHORTCUT;
    const steps = homeSteps();
    pass.grid[c.y][c.x] = TILE.WALL;
    if (steps < bestSteps) { bestSteps = steps; shortcut = c; }
  }
  if (!shortcut && candidates.length) shortcut = candidates[0];
  if (shortcut) {
    pass.grid[shortcut.y][shortcut.x] = TILE.SHORTCUT;
    changed.push({ x: shortcut.x, y: shortcut.y, kind: "new shortcut" });
    notes.push("a rockfall cracks a shortcut (S) through a border wall");
  }
  // Aggressive newcomers hunt the homeward road.
  let nid = 500;
  for (const region of [4, 3, 1]) {
    const rx = region % 3, ry = Math.floor(region / 3);
    for (let tries = 0; tries < 200; tries++) {
      const x = rx * 18 + rng.int(1, 16), y = ry * 12 + rng.int(1, 10);
      if (isWalkable(pass, x, y, ["rope"]) && !pass.enemies.some((e) => e.alive && e.x === x && e.y === y)) {
        pass.enemies.push({ id: nid++, kind: "wolf", glyph: "W", name: "Storm Wolf", x, y, hp: 14, maxHp: 14, poise: 8, maxPoise: 8, intentOffset: rng.int(0, 3), aggressive: true, slowed: 0, blinded: 0, alive: true });
        changed.push({ x, y, kind: "storm wolf" });
        break;
      }
    }
  }
  notes.push("3 Storm Wolves (W) now hunt the road home");
  pass.changedTiles = changed;
  pass.changeNotes = notes;
  const after = homeRouteMeasure(state);
  const oldKeys = new Set(before ? before.tiles.map((t) => t.x + "," + t.y) : []);
  const blockedOnOldRoute = changed.filter((c) => c.kind !== "storm wolf" && oldKeys.has(c.x + "," + c.y)).length;
  pass.homeRoute = {
    before: before && { steps: before.steps, seq: before.seq },
    after: after && { steps: after.steps, seq: after.seq },
    blockedOnOldRoute,
  };
  state.banner = "THE PASS HAS CHANGED — " + notes.join(" • ");
  state.log.unshift("THE PASS HAS CHANGED! " + notes.join("; ") + ".");
}

export function tryMove(state, dx, dy) {
  if (state.finished) return false;
  if (state.packChoice) {
    state.log.unshift("Your pack is full — decide first: 1/2/3 swap a slot, 0 leaves the " +
      GEAR[state.packChoice.offered].name + " behind.");
    return false;
  }
  if (state.encounter) {
    // Moving away from an encounter is a retreat: the enemy recovers a little.
    const enemy = state.pass.enemies.find((e) => e.id === state.encounter.enemyId);
    state.encounter = null;
    if (enemy && enemy.alive) {
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + 2);
      enemy.poise = Math.min(enemy.maxPoise, enemy.poise + 2);
      state.log.unshift("You retreat! " + enemy.name + " recovers +2 HP, +2 poise (HP " + enemy.hp + ", poise " + enemy.poise + ").");
    }
  }
  const nx = state.player.x + dx, ny = state.player.y + dy;
  const foe = state.pass.enemies.find((e) => e.alive && e.x === nx && e.y === ny);
  if (foe) {
    startEncounter(state, foe);
    return true;
  }
  if (!isWalkable(state.pass, nx, ny, state.gear)) {
    const t = tileAt(state.pass, nx, ny);
    state.log.unshift(t === TILE.CREVASSE ? "A crevasse (%) blocks you — you need the Climbing Rope." : "Rock blocks the way.");
    return false;
  }
  state.player.x = nx; state.player.y = ny;
  state.turn++;
  state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
  onEnterTile(state);
  afterPlayerTurn(state);
  return true;
}

function onEnterTile(state) {
  const { x, y } = state.player;
  const t = tileAt(state.pass, x, y);
  state.justFoundGear = null;
  for (const id of Object.keys(GEAR)) {
    const spot = state.pass.gearSpots[id];
    if (spot.suppressed && (spot.x !== x || spot.y !== y)) spot.suppressed = false;
    if (!spot.taken && !spot.suppressed && spot.x === x && spot.y === y) collectGear(state, id);
  }
  if (t === TILE.ICE && !state.gear.includes("crampons")) {
    state.player.hp -= 3;
    state.log.unshift("Ice (*)! Without Iron Crampons you slip and take 3 damage (HP " + Math.max(0, state.player.hp) + ").");
  }
  if (t === TILE.RELIC && !state.carryingRelic) {
    state.carryingRelic = true;
    state.pass.grid[y][x] = TILE.FLOOR;
    state.log.unshift("You take the Sunspire Relic! Carry it home to the Exit (>).");
    completeObjective(state, "Relic recovered!");
  }
  if (t === TILE.CURSE) {
    if (state.gear.includes(state.quest.neededGear)) {
      state.pass.grid[y][x] = TILE.FLOOR;
      state.log.unshift("The " + GEAR[state.quest.neededGear].name + " shatters the Curse Stone!");
      completeObjective(state, "Curse broken!");
    } else {
      state.log.unshift("The Curse Stone hums. You need the " + GEAR[state.quest.neededGear].name + " to break it.");
    }
  }
  if (t === TILE.EXIT) {
    if (state.quest.objectiveDone) finishRun(state, true);
    else state.log.unshift("The Exit home. Finish the quest first, then return here.");
  }
  if (state.player.hp <= 0) finishRun(state, false);
}

// Picking gear up: straight into the pack while a slot is free; with a
// full pack it opens the swap decision instead (state.packChoice) and
// the gear stays on the ground until the player chooses.
export function collectGear(state, gearId) {
  const spot = state.pass.gearSpots[gearId];
  if (spot.taken || state.gear.includes(gearId)) return;
  if (state.gear.length >= PACK_LIMIT) {
    state.packChoice = { offered: gearId };
    state.log.unshift("PACK FULL (" + PACK_LIMIT + "/" + PACK_LIMIT + ")! The " + GEAR[gearId].name +
      " (" + GEAR[gearId].glyph + ") will not fit — swap a slot (1/2/3) or leave it (0).");
    return;
  }
  spot.taken = true;
  state.gear.push(gearId);
  if (!state.readiedGear) state.readiedGear = gearId;
  state.justFoundGear = gearId;
  const syn = activeSynergies(state.gear);
  state.log.unshift("GEAR FOUND: " + GEAR[gearId].name + " (" + GEAR[gearId].glyph + ") — safe against " +
    GEAR[gearId].guards + ". Pack " + state.gear.length + "/" + PACK_LIMIT +
    (syn.length ? ". Synergy: " + syn.map((x) => x.name).join(", ") + "." : "."));
}

// Resolve the full-pack decision. slot 0..2 swaps that carried piece
// out (it drops at your feet, collectable again later); null refuses
// and leaves the offered gear where it lies.
export function resolvePackChoice(state, slot) {
  if (!state.packChoice) return false;
  const offered = state.packChoice.offered;
  const spot = state.pass.gearSpots[offered];
  state.packChoice = null;
  if (slot === null || slot === undefined) {
    spot.suppressed = true;
    state.log.unshift("You leave the " + GEAR[offered].name + " behind. Your pack stays as it is.");
    return true;
  }
  const dropped = state.gear[slot];
  const beforeSyn = activeSynergies(state.gear).map((x) => x.name);
  state.gear[slot] = offered;
  spot.taken = true;
  const dropSpot = state.pass.gearSpots[dropped];
  dropSpot.taken = false;
  dropSpot.x = state.player.x; dropSpot.y = state.player.y;
  dropSpot.region = state.playerRegion;
  dropSpot.suppressed = true;
  if (state.readiedGear === dropped) state.readiedGear = offered;
  state.justFoundGear = offered;
  const afterSyn = activeSynergies(state.gear).map((x) => x.name);
  const broken = beforeSyn.filter((n) => !afterSyn.includes(n));
  const gained = afterSyn.filter((n) => !beforeSyn.includes(n));
  state.log.unshift("SWAP: " + GEAR[dropped].name + " dropped, " + GEAR[offered].name + " packed" +
    (broken.length ? " — synergy broken: " + broken.join(", ") : "") +
    (gained.length ? " — synergy completed: " + gained.join(", ") : "") + ".");
  return true;
}

export function afterPlayerTurn(state) {
  if (state.finished) return;
  if (state.player.hp <= 0) { finishRun(state, false); return; }
  moveEnemies(state);
  const foe = adjacentEnemy(state);
  if (foe && !state.encounter) startEncounter(state, foe);
}

function moveEnemies(state) {
  for (const e of state.pass.enemies) {
    if (!e.alive) continue;
    if (e.slowed > 0) { e.slowed--; continue; }
    const dist = Math.abs(e.x - state.player.x) + Math.abs(e.y - state.player.y);
    const sameRegion = regionIndexAt(e.x, e.y) === state.playerRegion;
    const sight = e.aggressive ? 99 : 6;
    if (!sameRegion || dist > sight || dist <= 1) continue;
    const steps = e.aggressive && !state.gear.includes("horn") ? 2 : 1;
    for (let s = 0; s < steps; s++) {
      const dx = Math.sign(state.player.x - e.x), dy = Math.sign(state.player.y - e.y);
      const tries = Math.abs(state.player.x - e.x) >= Math.abs(state.player.y - e.y) ? [[dx, 0], [0, dy]] : [[0, dy], [dx, 0]];
      for (const [mx, my] of tries) {
        const nx = e.x + mx, ny = e.y + my;
        const occupied = state.pass.enemies.some((o) => o.alive && o !== e && o.x === nx && o.y === ny);
        if (isWalkable(state.pass, nx, ny, ["rope"]) && !occupied && !(nx === state.player.x && ny === state.player.y)) {
          e.x = nx; e.y = ny; break;
        }
      }
    }
  }
}

export function finishRun(state, won) {
  state.finished = true;
  state.won = won;
  state.encounter = null;
  state.log.unshift(won ? "You reach the Exit. The mountain lets you go." : "Your strength fails on the pass...");
}

export function outcomeSummary(state) {
  return {
    outcome: state.won ? "QUEST COMPLETE — HOME SAFE" : "RUN ENDED — THE PASS KEEPS YOU",
    quest: state.quest.name,
    questDone: state.quest.objectiveDone,
    farthest: "Region " + (state.farthestRegion + 1) + " — " + REGION_NAMES[state.farthestRegion],
    turns: state.turn, kills: state.kills, seed: state.seed,
    gear: state.gear.map((g) => GEAR[g].name).join(", ") || "none",
    synergies: activeSynergies(state.gear).map((x) => x.name).join(", ") || "none",
    homeRoute: state.pass.homeRoute,
  };
}

export { questStepText };
