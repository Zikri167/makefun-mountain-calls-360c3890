// encounter-combat.js — ordinary encounters: readable enemy intent,
// tactical terrain and three numbered choices with real trade-offs.

import { GEAR, TILE, tileAt } from "./pass-builder.js";

export const INTENTS = [
  { id: "strike", label: "STRIKE — hits for 5", damage: 5 },
  { id: "charge", label: "CHARGE — hits for 7 (fails on gravel)", damage: 7 },
  { id: "guard", label: "GUARD — deals 0, enemy recovers +3 HP", damage: 0 },
  { id: "wind", label: "CALL WIND — hits for 2 and pushes you back", damage: 2 },
];

export function intentFor(enemy, turn) {
  return INTENTS[(turn + enemy.intentOffset) % INTENTS.length];
}

export function terrainNote(pass, x, y) {
  const t = tileAt(pass, x, y);
  if (t === TILE.HIGH) return "HIGH GROUND (^): incoming damage −3";
  if (t === TILE.GRAVEL) return "GRAVEL (:): enemy CHARGE fails here";
  if (t === TILE.ICE) return "ICE (*): Crampons keep you steady";
  if (t === TILE.CREVASSE) return "CREVASSE (%): Rope keeps you safe";
  return "Open trail (.): no terrain bonus";
}

export function adjacentEnemy(state) {
  return state.pass.enemies.find(
    (e) => e.alive && Math.abs(e.x - state.player.x) + Math.abs(e.y - state.player.y) === 1
  ) || null;
}

export function startEncounter(state, enemy) {
  state.encounter = { enemyId: enemy.id };
  state.log.unshift("Encounter! " + enemy.name + " blocks the trail. Read its intent, then choose 1, 2 or 3.");
}

function enemyStrike(state, enemy, opts) {
  const intent = intentFor(enemy, state.turn);
  if (enemy.blinded > 0) {
    enemy.blinded--;
    state.log.unshift(enemy.name + " is blinded by lantern light and loses its turn!");
    return;
  }
  let dmg = intent.damage;
  const playerTile = tileAt(state.pass, state.player.x, state.player.y);
  const enemyTile = tileAt(state.pass, enemy.x, enemy.y);
  if (intent.id === "charge" && (playerTile === TILE.GRAVEL || enemyTile === TILE.GRAVEL)) {
    state.log.unshift(enemy.name + " CHARGES — and skids out on the gravel! No damage.");
    dmg = 0;
  }
  if (intent.id === "guard") {
    enemy.hp = Math.min(enemy.maxHp, enemy.hp + 3);
    state.log.unshift(enemy.name + " GUARDS and recovers +3 HP (now " + enemy.hp + ").");
    return;
  }
  if (playerTile === TILE.HIGH && dmg > 0) dmg = Math.max(0, dmg - 3);
  if (opts && opts.brace) dmg = Math.ceil(dmg / 2);
  if (state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern") && dmg > 0) {
    dmg += 1;
    state.log.unshift("Darkness! Without a Lantern you misjudge the blow (+1 damage).");
  }
  state.player.hp -= dmg;
  state.log.unshift(enemy.name + " uses " + intent.id.toUpperCase() + " — you take " + dmg + " damage (HP " + Math.max(0, state.player.hp) + ").");
  if (intent.id === "wind" && dmg >= 0) pushPlayer(state, enemy);
}

function pushPlayer(state, enemy) {
  const dx = Math.sign(state.player.x - enemy.x);
  const dy = Math.sign(state.player.y - enemy.y);
  const nx = state.player.x + dx, ny = state.player.y + dy;
  const t = tileAt(state.pass, nx, ny);
  if (t !== TILE.WALL && t !== TILE.LANDSLIDE) {
    state.player.x = nx; state.player.y = ny;
    state.log.unshift("The wind shoves you back a tile!");
  }
}

function finishIfDead(state, enemy) {
  if (enemy.hp <= 0 && enemy.alive) {
    enemy.alive = false;
    state.kills++;
    state.encounter = null;
    state.log.unshift(enemy.name + " is defeated! The trail is clear.");
    if (enemy.isBeast) state.onObjectiveDone("The Beast is driven out!");
    return true;
  }
  return false;
}

// Choice 1: direct strike. Big damage, full enemy answer.
export function chooseStrike(state) {
  const enemy = currentEnemy(state);
  if (!enemy) return;
  const darkPenalty = state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern");
  const dmg = darkPenalty ? 4 : 7;
  enemy.hp -= dmg;
  state.log.unshift("You STRIKE for " + dmg + (darkPenalty ? " (darkness spoils your aim)" : "") + ". " + enemy.name + " HP " + Math.max(0, enemy.hp) + "/" + enemy.maxHp + ".");
  if (!finishIfDead(state, enemy)) enemyStrike(state, enemy, {});
  endEncounterTurn(state);
}

// Choice 2: take terrain and brace. Small damage, enemy answer blunted.
export function chooseTerrainGuard(state) {
  const enemy = currentEnemy(state);
  if (!enemy) return;
  const spot = bestGuardTile(state);
  if (spot) {
    state.player.x = spot.x; state.player.y = spot.y;
    state.log.unshift("You step onto " + (tileAt(state.pass, spot.x, spot.y) === TILE.HIGH ? "HIGH GROUND (^)" : "GRAVEL (:)") + " and brace.");
  } else {
    state.log.unshift("No better ground beside you — you brace where you stand.");
  }
  enemy.hp -= 2;
  state.player.energy = Math.min(state.player.maxEnergy, state.player.energy + 1);
  state.log.unshift("Guarding jab: 2 damage. Energy +1 (now " + state.player.energy + ").");
  if (!finishIfDead(state, enemy)) enemyStrike(state, enemy, { brace: true });
  endEncounterTurn(state);
}

// Choice 3: gear trick. Costs 3 energy; effect depends on carried gear.
export function chooseGearTrick(state) {
  const enemy = currentEnemy(state);
  if (!enemy) return;
  if (state.player.energy < 3) {
    state.log.unshift("Not enough energy for a gear trick (need 3, have " + state.player.energy + ").");
    return;
  }
  const gearId = state.gear.includes("lantern") ? "lantern" : state.gear.includes("crampons") ? "crampons" : state.gear.includes("rope") ? "rope" : null;
  if (!gearId) {
    state.log.unshift("You carry no gear yet — find Crampons, a Lantern or a Rope first.");
    return;
  }
  state.player.energy -= 3;
  if (gearId === "lantern") {
    enemy.blinded = 1;
    enemy.hp -= 1;
    state.log.unshift("LANTERN BLIND! " + enemy.name + " loses its next turn. (Energy " + state.player.energy + ")");
  } else if (gearId === "crampons") {
    enemy.hp -= 4; enemy.slowed = 2;
    state.log.unshift("CRAMPON KICK! 4 damage and " + enemy.name + " is slowed for 2 turns. (Energy " + state.player.energy + ")");
  } else {
    enemy.hp -= 3; enemy.slowed = 1;
    state.log.unshift("ROPE TRIP! 3 damage and " + enemy.name + " stumbles (slowed 1 turn). (Energy " + state.player.energy + ")");
  }
  if (!finishIfDead(state, enemy)) enemyStrike(state, enemy, {});
  endEncounterTurn(state);
}

export function gearTrickLabel(state) {
  if (state.gear.includes("lantern")) return GEAR.lantern.trick + " — enemy loses its turn (cost 3 energy)";
  if (state.gear.includes("crampons")) return GEAR.crampons.trick + " — 4 damage + slow (cost 3 energy)";
  if (state.gear.includes("rope")) return GEAR.rope.trick + " — 3 damage + slow (cost 3 energy)";
  return "Gear trick — find gear first (cost 3 energy)";
}

function bestGuardTile(state) {
  const spots = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: state.player.x + dx, y: state.player.y + dy }));
  const free = spots.filter((s) => {
    const t = tileAt(state.pass, s.x, s.y);
    const blocked = state.pass.enemies.some((e) => e.alive && e.x === s.x && e.y === s.y);
    return !blocked && t !== TILE.WALL && t !== TILE.LANDSLIDE && t !== TILE.CREVASSE;
  });
  return free.find((s) => tileAt(state.pass, s.x, s.y) === TILE.HIGH)
    || free.find((s) => tileAt(state.pass, s.x, s.y) === TILE.GRAVEL)
    || null;
}

export function currentEnemy(state) {
  if (!state.encounter) return null;
  return state.pass.enemies.find((e) => e.id === state.encounter.enemyId && e.alive) || null;
}

function endEncounterTurn(state) {
  state.turn++;
  state.player.energy = Math.min(state.player.maxEnergy, state.player.energy + 1);
  state.afterPlayerTurn();
}
