// game-state.js — the run itself: player, movement, hazards, enemy turns,
// the changing pass on the way home, and win/lose outcomes.

import { makeRng } from "./seeded-rng.js";
import { GEAR, PASS_H, PASS_W, REGION_NAMES, TILE, buildPass, findPath, isWalkable, regionIndexAt, tileAt } from "./pass-builder.js";
import { buildQuest, questStepText } from "./quest-clues.js";
import { adjacentEnemy, startEncounter } from "./encounter-combat.js";

export function newRun(seed) {
  const pass = buildPass(seed);
  const quest = buildQuest(pass);
  const state = {
    seed, pass, quest,
    player: { x: pass.start.x, y: pass.start.y, hp: 30, maxHp: 30, energy: 6, maxEnergy: 10 },
    gear: [], turn: 0, kills: 0, farthestRegion: 0,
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

export function changePassForReturn(state) {
  const pass = state.pass;
  if (pass.passChanged) return;
  pass.passChanged = true;
  const rng = makeRng("return:" + state.seed);
  const notes = [];
  // Landslides: block some floor tiles, keeping a walkable route home.
  let placed = 0;
  for (let tries = 0; tries < 400 && placed < 9; tries++) {
    const x = rng.int(2, PASS_W - 3), y = rng.int(2, PASS_H - 3);
    if (pass.grid[y][x] !== TILE.FLOOR) continue;
    if (Math.abs(x - state.player.x) + Math.abs(y - state.player.y) < 4) continue;
    pass.grid[y][x] = TILE.LANDSLIDE;
    if (findPath(pass, state.player, pass.start, ["crampons", "lantern", "rope"]) < 0) {
      pass.grid[y][x] = TILE.FLOOR;
    } else placed++;
  }
  notes.push(placed + " landslides (X) block old trails");
  // A gate moves: seal one gate, open a fresh gap on the same border.
  const gate = pass.gates[rng.int(0, pass.gates.length - 1)];
  pass.grid[gate.y][gate.x] = TILE.WALL;
  let moved = false;
  for (let d = 2; d < 8 && !moved; d++) {
    for (const [nx, ny] of [[gate.x + d, gate.y], [gate.x - d, gate.y], [gate.x, gate.y + d], [gate.x, gate.y - d]]) {
      if (nx > 0 && ny > 0 && nx < PASS_W - 1 && ny < PASS_H - 1 && pass.grid[ny][nx] === TILE.WALL) {
        pass.grid[ny][nx] = TILE.GATE;
        gate.x = nx; gate.y = ny; moved = true; break;
      }
    }
  }
  notes.push("one gate (+) has moved to a new gap");
  // Fresh ice spreads.
  let ice = 0;
  for (let tries = 0; tries < 200 && ice < 8; tries++) {
    const x = rng.int(2, PASS_W - 3), y = rng.int(2, PASS_H - 3);
    if (pass.grid[y][x] === TILE.FLOOR) { pass.grid[y][x] = TILE.ICE; ice++; }
  }
  notes.push("fresh ice (*) spreads across the trail");
  // Aggressive newcomers hunt the homeward road.
  let nid = 500;
  for (const region of [4, 3, 1]) {
    const rx = region % 3, ry = Math.floor(region / 3);
    for (let tries = 0; tries < 200; tries++) {
      const x = rx * 18 + rng.int(1, 16), y = ry * 12 + rng.int(1, 10);
      if (isWalkable(pass, x, y, ["rope"]) && !pass.enemies.some((e) => e.alive && e.x === x && e.y === y)) {
        pass.enemies.push({ id: nid++, kind: "wolf", glyph: "W", name: "Storm Wolf", x, y, hp: 14, maxHp: 14, intentOffset: rng.int(0, 3), aggressive: true, slowed: 0, blinded: 0, alive: true });
        break;
      }
    }
  }
  notes.push("3 Storm Wolves (W) now hunt the road home");
  pass.changeNotes = notes;
  state.banner = "THE PASS HAS CHANGED — " + notes.join(" • ");
  state.log.unshift("THE PASS HAS CHANGED! " + notes.join("; ") + ".");
}

export function tryMove(state, dx, dy) {
  if (state.finished) return false;
  if (state.encounter) {
    // Moving away from an encounter is a retreat: the enemy recovers a little.
    const enemy = state.pass.enemies.find((e) => e.id === state.encounter.enemyId);
    state.encounter = null;
    if (enemy && enemy.alive) {
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + 2);
      state.log.unshift("You retreat! " + enemy.name + " recovers +2 HP (now " + enemy.hp + ").");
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
    if (!spot.taken && spot.x === x && spot.y === y) collectGear(state, id);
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

export function collectGear(state, gearId) {
  const spot = state.pass.gearSpots[gearId];
  if (spot.taken) return;
  spot.taken = true;
  state.gear.push(gearId);
  state.justFoundGear = gearId;
  state.log.unshift("GEAR FOUND: " + GEAR[gearId].name + " (" + GEAR[gearId].glyph + ") — safe against " + GEAR[gearId].guards + ".");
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
    const steps = e.aggressive ? 2 : 1;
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
  };
}

export { questStepText };
