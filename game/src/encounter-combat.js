// encounter-combat.js — ordinary encounters: readable enemy intent, the
// turning mountain wind, tactical terrain and three numbered choices
// with real trade-offs.

import { GEAR, TILE, tileAt } from "./pass-builder.js";

export const INTENTS = [
  { id: "strike", label: "STRIKE — 5 damage", damage: 5 },
  { id: "charge", label: "CHARGE — 7 damage (fails on gravel)", damage: 7 },
  { id: "guard", label: "GUARD — 0 damage, enemy recovers +3 HP", damage: 0 },
  { id: "wind", label: "CALL WIND — 2 damage + gust shove", damage: 2 },
];

export function intentFor(enemy, turn) {
  return INTENTS[(turn + enemy.intentOffset) % INTENTS.length];
}

// The mountain wind turns like a slow compass: EAST → SOUTH → WEST →
// NORTH, holding each direction for three turns, the same for every run
// that reaches the same turn. It bends every fight it blows through:
//  · a CHARGE or CALL WIND gust shoves you one tile downwind, unless you
//    stand on gravel (:) or braced this turn — and where you land matters
//    (ice without Crampons +2, a crevasse without the Rope +3);
//  · your STRIKE rides the wind for +2 or fights it for −2;
//  · the enemy's STRIKE/CHARGE gains +1 downwind, loses 1 upwind.
export const WINDS = [
  { id: "east", name: "EAST", arrow: "→", dx: 1, dy: 0 },
  { id: "south", name: "SOUTH", arrow: "↓", dx: 0, dy: 1 },
  { id: "west", name: "WEST", arrow: "←", dx: -1, dy: 0 },
  { id: "north", name: "NORTH", arrow: "↑", dx: 0, dy: -1 },
];

export function windAt(turn) {
  return WINDS[Math.floor(turn / 3) % WINDS.length];
}

export function windShiftIn(turn) {
  return 3 - (turn % 3);
}

export function nextWind(turn) {
  return WINDS[(Math.floor(turn / 3) + 1) % WINDS.length];
}

// +1 when the wind blows from `from` toward `to`, −1 against, 0 across.
function windAlignment(wind, from, to) {
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  if (wind.dx === dx && wind.dy === dy) return 1;
  if (wind.dx === -dx && wind.dy === -dy) return -1;
  return 0;
}

const TILE_WORD = {
  "#": "rock (#)", ".": "open trail (.)", "^": "HIGH GROUND (^)", ":": "GRAVEL (:)",
  "*": "ICE (*)", "%": "CREVASSE (%)", "+": "a gate (+)", "X": "a landslide (X)",
  ">": "the Exit (>)", "R": "the Relic (R)", "C": "the Curse Stone (C)",
};

function tileWord(t) {
  return TILE_WORD[t] || "the trail";
}

// Where a gust would put the player this turn, and what it would cost.
export function gustLanding(state) {
  const wind = windAt(state.turn);
  const x = state.player.x + wind.dx;
  const y = state.player.y + wind.dy;
  const t = tileAt(state.pass, x, y);
  const foeThere = state.pass.enemies.some((e) => e.alive && e.x === x && e.y === y);
  let cost = 0;
  let note = "you lose your footing and your position";
  if (t === TILE.WALL || t === TILE.LANDSLIDE || foeThere) {
    note = "rock and bodies leave no room — the shove fails";
    return { x, y, tile: t, blocked: true, cost, note };
  }
  if (t === TILE.ICE && !state.gear.includes("crampons")) { cost = 2; note = "no Crampons: +2 slip damage"; }
  else if (t === TILE.ICE) note = "your Crampons hold on the ice";
  else if (t === TILE.CREVASSE && !state.gear.includes("rope")) { cost = 3; note = "no Rope: +3 damage in the drop"; }
  else if (t === TILE.CREVASSE) note = "your Rope catches you at the lip";
  else if (t === TILE.GRAVEL) note = "you land on gravel and stop there";
  return { x, y, tile: t, blocked: false, cost, note };
}

export function windLine(state) {
  const wind = windAt(state.turn);
  const next = nextWind(state.turn);
  return "MOUNTAIN WIND " + wind.arrow + " " + wind.name + " " + next.arrow + " " + next.name +
    " in " + windShiftIn(state.turn) + (windShiftIn(state.turn) === 1 ? " turn" : " turns") +
    " · gusts shove " + wind.name + " unless gravel/braced";
}

// The encounter panel's wind box: this turn's wind and what it does to
// the three choices in front of the player right now.
export function windConsequence(state, enemy) {
  const wind = windAt(state.turn);
  const intent = intentFor(enemy, state.turn);
  const landing = gustLanding(state);
  const onGravel = tileAt(state.pass, state.player.x, state.player.y) === TILE.GRAVEL;
  const strike = strikeDamage(state, enemy);
  const gustName = intent.id === "wind" ? "CALL WIND" : "CHARGE";
  let shove;
  if (intent.id !== "charge" && intent.id !== "wind") {
    shove = intent.id === "guard"
      ? "GUARD brings no gust — this turn the wind only bends damage."
      : "STRIKE brings no gust — this turn the wind only bends damage.";
  } else if (onGravel) {
    shove = gustName + " gust: you stand on GRAVEL (:) — the wind cannot move you.";
  } else if (landing.blocked) {
    shove = gustName + " gust blows " + wind.name + ", but " + landing.note + ".";
  } else {
    shove = gustName + " gust shoves you " + wind.name + " onto " + tileWord(landing.tile) +
      " — " + landing.note + ". Brace (2) holds your ground: no shove.";
  }
  const swing = strike.windNote ? " Your STRIKE " + strike.windNote + "." : " Your STRIKE crosses the wind: no bonus or penalty.";
  const foeSwing = windAlignment(wind, enemy, state.player);
  const foeNote = (intent.id === "strike" || intent.id === "charge") && foeSwing !== 0
    ? " The enemy's blow " + (foeSwing > 0 ? "rides the wind: +1 damage." : "fights the wind: −1 damage.")
    : "";
  return shove + swing + foeNote;
}

export function terrainNote(pass, x, y) {
  const t = tileAt(pass, x, y);
  if (t === TILE.HIGH) return "HIGH (^): −3 taken";
  if (t === TILE.GRAVEL) return "GRAVEL (:): CHARGE fails";
  if (t === TILE.ICE) return "ICE (*): Crampons keep you steady";
  if (t === TILE.CREVASSE) return "CREVASSE (%): Rope keeps you safe";
  return "open trail: no terrain bonus";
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
  // The wind bends a swung blow: +1 downwind, −1 upwind.
  if ((intent.id === "strike" || intent.id === "charge") && dmg > 0) {
    const swing = windAlignment(windAt(state.turn), enemy, state.player);
    if (swing !== 0) {
      dmg = Math.max(0, dmg + swing);
      state.log.unshift(swing > 0 ? "The wind carries the blow in (+1 damage)." : "The blow fights the wind (−1 damage).");
    }
  }
  if (playerTile === TILE.HIGH && dmg > 0) dmg = Math.max(0, dmg - 3);
  if (opts && opts.brace) dmg = Math.ceil(dmg / 2);
  if (state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern") && dmg > 0) {
    dmg += 1;
    state.log.unshift("Darkness! Without a Lantern you misjudge the blow (+1 damage).");
  }
  state.player.hp -= dmg;
  state.log.unshift(enemy.name + " uses " + intent.id.toUpperCase() + " — you take " + dmg + " damage (HP " + Math.max(0, state.player.hp) + ").");
  if (intent.id === "charge" || intent.id === "wind") gustShove(state, opts);
}

// A CHARGE or CALL WIND rides a gust that shoves the player one tile
// downwind. Gravel footing or a braced stance holds ground; the landing
// tile can hurt (ice, crevasse) when the matching gear is missing.
function gustShove(state, opts) {
  const wind = windAt(state.turn);
  const playerTile = tileAt(state.pass, state.player.x, state.player.y);
  if (playerTile === TILE.GRAVEL) {
    state.log.unshift("Gravel footing! The " + wind.name + " gust cannot move you.");
    return;
  }
  if (opts && opts.brace) {
    state.log.unshift("Braced! You lean into the " + wind.name + " gust and hold your ground.");
    return;
  }
  const landing = gustLanding(state);
  if (landing.blocked) {
    state.log.unshift("The " + wind.name + " gust slams you — but " + landing.note + ".");
    return;
  }
  state.player.x = landing.x;
  state.player.y = landing.y;
  state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
  state.log.unshift("The gust shoves you " + wind.name + " onto " + tileWord(landing.tile) + "!");
  if (landing.cost > 0) {
    state.player.hp -= landing.cost;
    state.log.unshift("The landing hurts: " + landing.note + " (HP " + Math.max(0, state.player.hp) + ").");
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

// What a direct strike would deal right now: 7, spoiled to 4 by
// darkness, then bent by the wind (+2 downwind, −2 upwind). The panel
// prints this same number on the button, so the choice is never a guess.
export function strikeDamage(state, enemy) {
  const dark = state.pass.darkRegion === state.playerRegion && !state.gear.includes("lantern");
  let dmg = dark ? 4 : 7;
  const swing = windAlignment(windAt(state.turn), state.player, enemy);
  let windNote = "";
  if (swing > 0) { dmg += 2; windNote = "rides the wind (+2)"; }
  if (swing < 0) { dmg -= 2; windNote = "fights the wind (−2)"; }
  return { dmg: Math.max(2, dmg), dark, windNote };
}

// Choice 1: direct strike. Big damage, full enemy answer.
export function chooseStrike(state) {
  const enemy = currentEnemy(state);
  if (!enemy) return;
  const strike = strikeDamage(state, enemy);
  enemy.hp -= strike.dmg;
  state.log.unshift("You STRIKE for " + strike.dmg +
    (strike.dark ? " (darkness spoils your aim)" : "") +
    (strike.windNote ? " — your blow " + strike.windNote : "") +
    ". " + enemy.name + " HP " + Math.max(0, enemy.hp) + "/" + enemy.maxHp + ".");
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

// Where Brace would step this turn, and why. When a gust is coming
// (CHARGE / CALL WIND) gravel footing outranks high ground, because
// gravel also cancels the shove; against a plain STRIKE the −3 of high
// ground is worth more. The panel prints this plan on the button.
export function bracePlan(state, enemy) {
  const intent = intentFor(enemy, state.turn);
  const gustComing = intent.id === "charge" || intent.id === "wind";
  const spots = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: state.player.x + dx, y: state.player.y + dy, dx, dy }));
  const free = spots.filter((s) => {
    const t = tileAt(state.pass, s.x, s.y);
    const blocked = state.pass.enemies.some((e) => e.alive && e.x === s.x && e.y === s.y);
    return !blocked && t !== TILE.WALL && t !== TILE.LANDSLIDE && t !== TILE.CREVASSE;
  });
  const first = gustComing ? TILE.GRAVEL : TILE.HIGH;
  const second = gustComing ? TILE.HIGH : TILE.GRAVEL;
  const spot = free.find((s) => tileAt(state.pass, s.x, s.y) === first)
    || free.find((s) => tileAt(state.pass, s.x, s.y) === second)
    || null;
  if (!spot) {
    return { spot: null, label: "hold your ground here — halve the intent, shrug off the gust, +1 energy" };
  }
  const dirWord = spot.dx > 0 ? "EAST" : spot.dx < 0 ? "WEST" : spot.dy > 0 ? "SOUTH" : "NORTH";
  const ground = tileAt(state.pass, spot.x, spot.y) === TILE.GRAVEL
    ? "GRAVEL (:): no shove, CHARGE skids out"
    : "HIGH GROUND (^): −3 damage taken";
  return { spot, label: "step " + dirWord + " to " + ground + ", deal 2, halve the intent, +1 energy" };
}

function bestGuardTile(state) {
  const enemy = currentEnemy(state);
  return enemy ? bracePlan(state, enemy).spot : null;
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
