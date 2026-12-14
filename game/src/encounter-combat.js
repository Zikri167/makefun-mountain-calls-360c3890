// encounter-combat.js — ordinary encounters: telegraphed enemy intent,
// the turning mountain wind, a visible poise meter, and four numbered
// choices whose exact forecast is printed before you commit. The
// forecast and the real resolution run the same simulation
// (simulateChoice), so the numbers on the buttons cannot lie.

import { GEAR, TILE, tileAt } from "./pass-builder.js";
import { hasSynergy } from "./gear-pack.js";

export const INTENTS = [
  { id: "strike", label: "STRIKE — 5 damage", damage: 5 },
  { id: "charge", label: "CHARGE — 7 damage (fails on gravel)", damage: 7 },
  { id: "guard", label: "GUARD — 0 damage, enemy recovers +3 HP, +3 poise", damage: 0 },
  { id: "wind", label: "CALL WIND — 2 damage + gust shove", damage: 2 },
];

export function intentFor(enemy, turn) {
  return INTENTS[(turn + enemy.intentOffset) % INTENTS.length];
}

// The mountain wind turns like a slow compass: EAST → SOUTH → WEST →
// NORTH, holding each direction for three turns, the same for every run
// that reaches the same turn. It bends every fight it blows through:
//  · a CHARGE or CALL WIND gust shoves you one tile downwind, unless you
//    stand on gravel (:), braced, anchored by Crampons+Rope, or flared
//    your Storm Cloak — and where you land matters (ice without
//    Crampons +2, a crevasse without the Rope +3);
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
  ">": "the Exit (>)", "R": "the Relic (R)", "C": "the Curse Stone (C)", "S": "the shortcut (S)",
};

function tileWord(t) {
  return TILE_WORD[t] || "the trail";
}

// Where a gust would put the player this turn, and what it would cost.
// `sim` is anything shaped like the state (player, gear, pass, turn), so
// the forecast can ask about a position the player has not stepped to yet.
export function gustLanding(sim) {
  const wind = windAt(sim.turn);
  const x = sim.player.x + wind.dx;
  const y = sim.player.y + wind.dy;
  const t = tileAt(sim.pass, x, y);
  const foeThere = sim.pass.enemies.some((e) => e.alive && e.x === x && e.y === y);
  let cost = 0;
  let note = "you lose your footing and your position";
  if (t === TILE.WALL || t === TILE.LANDSLIDE || foeThere) {
    note = "rock and bodies leave no room — the shove fails";
    return { x, y, tile: t, blocked: true, cost, note };
  }
  if (sim.gear.includes("cloak")) {
    note = "your Storm Cloak spreads and the landing costs 0";
  } else if (t === TILE.ICE && !sim.gear.includes("crampons")) { cost = 2; note = "no Crampons: +2 slip damage"; }
  else if (t === TILE.ICE) note = "your Crampons hold on the ice";
  else if (t === TILE.CREVASSE && !sim.gear.includes("rope")) { cost = 3; note = "no Rope: +3 damage in the drop"; }
  else if (t === TILE.CREVASSE) note = "your Rope catches you at the lip";
  else if (t === TILE.GRAVEL) note = "you land on gravel and stop there";
  return { x, y, tile: t, blocked: false, cost, note };
}

export function windLine(state) {
  const wind = windAt(state.turn);
  const next = nextWind(state.turn);
  return "MOUNTAIN WIND " + wind.arrow + " " + wind.name + " → " + next.arrow + " " + next.name +
    " in " + windShiftIn(state.turn) + (windShiftIn(state.turn) === 1 ? " turn" : " turns") +
    " · gusts shove " + wind.name;
}

// The encounter panel's wind box: this turn's wind and what it does to
// the choices in front of the player right now.
export function windConsequence(state, enemy) {
  const wind = windAt(state.turn);
  const intent = intentFor(enemy, state.turn);
  const landing = gustLanding(state);
  const onGravel = tileAt(state.pass, state.player.x, state.player.y) === TILE.GRAVEL;
  const strike = strikeDamage(state, enemy);
  const gustName = intent.id === "wind" ? "CALL WIND" : "CHARGE";
  let shove;
  if (intent.id !== "charge" && intent.id !== "wind") {
    shove = intent.id.toUpperCase() + " brings no gust — this turn the wind only bends damage.";
  } else if (hasSynergy(state.gear, "anchored")) {
    shove = gustName + " gust: ANCHORED TRAVERSE — Crampons+Rope hold you fast, no shove.";
  } else if (onGravel) {
    shove = gustName + " gust: you stand on GRAVEL (:) — the wind cannot move you.";
  } else if (landing.blocked) {
    shove = gustName + " gust blows " + wind.name + ", but " + landing.note + ".";
  } else {
    shove = "Gust shoves you " + wind.name + " onto " + tileWord(landing.tile) +
      " — " + landing.note + ". Brace (2) holds ground.";
  }
  const swing = strike.windNote ? " Strike " + strike.windNote + "." : " Strike crosses the wind.";
  const foeSwing = windAlignment(wind, enemy, state.player);
  const foeNote = (intent.id === "strike" || intent.id === "charge") && foeSwing !== 0
    ? " Enemy blow " + (foeSwing > 0 ? "rides wind +1." : "fights wind −1.")
    : "";
  return shove + swing + foeNote;
}

export function terrainNote(pass, x, y) {
  const t = tileAt(pass, x, y);
  if (t === TILE.HIGH) return "HIGH (^) −3 taken";
  if (t === TILE.GRAVEL) return "GRAVEL (:) no shove";
  if (t === TILE.ICE) return "ICE (*)";
  if (t === TILE.CREVASSE) return "CREVASSE (%)";
  if (t === TILE.LANDSLIDE) return "LANDSLIDE (X)";
  return "open trail";
}

export function adjacentEnemy(state) {
  return state.pass.enemies.find(
    (e) => e.alive && Math.abs(e.x - state.player.x) + Math.abs(e.y - state.player.y) === 1
  ) || null;
}

export function startEncounter(state, enemy) {
  state.encounter = { enemyId: enemy.id };
  state.log.unshift("Encounter! " + enemy.name + " blocks the trail. Read its intent and poise, then choose 1, 2, 3 or 4.");
}

export function currentEnemy(state) {
  if (!state.encounter) return null;
  return state.pass.enemies.find((e) => e.id === state.encounter.enemyId && e.alive) || null;
}

// What a direct strike would deal right now: 7, spoiled to 4 by
// darkness, bent by the wind (+2 downwind, −2 upwind), +1 more when the
// Lantern+Crampons synergy glints. Poise damage rides along: 2 base,
// +1 downwind, +1 from high ground, +1 from the glint.
export function strikeDamage(sim, enemy) {
  const dark = sim.pass.darkRegion === sim.playerRegion && !sim.gear.includes("lantern");
  let dmg = dark ? 4 : 7;
  let poise = 2;
  const swing = windAlignment(windAt(sim.turn), sim.player, enemy);
  let windNote = "";
  if (swing > 0) { dmg += 2; poise += 1; windNote = "rides the wind (+2)"; }
  if (swing < 0) { dmg -= 2; windNote = "fights the wind (−2)"; }
  const glint = hasSynergy(sim.gear, "glint");
  if (glint) { dmg += 1; poise += 1; }
  if (tileAt(sim.pass, sim.player.x, sim.player.y) === TILE.HIGH) poise += 1;
  return { dmg: Math.max(2, dmg), poise, dark, windNote, glint };
}

// Where Brace would step this turn, and why. When a gust is coming
// (CHARGE / CALL WIND) gravel footing outranks high ground, because
// gravel also cancels the shove; against a plain STRIKE the −3 of high
// ground is worth more. The panel prints this plan on the button.
export function bracePlan(sim, enemy) {
  const intent = intentFor(enemy, sim.turn);
  const gustComing = intent.id === "charge" || intent.id === "wind";
  const spots = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: sim.player.x + dx, y: sim.player.y + dy, dx, dy }));
  const free = spots.filter((s) => {
    const t = tileAt(sim.pass, s.x, s.y);
    const blocked = sim.pass.enemies.some((e) => e.alive && e.x === s.x && e.y === s.y);
    return !blocked && t !== TILE.WALL && t !== TILE.LANDSLIDE && t !== TILE.CREVASSE;
  });
  const first = gustComing ? TILE.GRAVEL : TILE.HIGH;
  const second = gustComing ? TILE.HIGH : TILE.GRAVEL;
  const spot = free.find((s) => tileAt(sim.pass, s.x, s.y) === first)
    || free.find((s) => tileAt(sim.pass, s.x, s.y) === second)
    || null;
  const jab = hasSynergy(sim.gear, "stormclimber") ? 4 : 2;
  if (!spot) {
    return { spot: null, jab, label: "hold here — halve intent, no shove, bank energy" };
  }
  const dirWord = spot.dx > 0 ? "EAST" : spot.dx < 0 ? "WEST" : spot.dy > 0 ? "SOUTH" : "NORTH";
  const ground = tileAt(sim.pass, spot.x, spot.y) === TILE.GRAVEL
    ? "GRAVEL (:) — no shove"
    : "HIGH (^) — −3 taken";
  return { spot, jab, label: "step " + dirWord + " to " + ground + ", jab " + jab };
}

// Choice 4's raw material: the best usable ground in the eight tiles
// around you (the enemy's own footing counts). Scree kicks and ice
// shards are poise tools; a rock drop and a crevasse shove hit harder.
// Using a tile spends it — kicked scree is gone, a filled crevasse
// becomes trail, pried landslide debris clears to gravel. The Ice Axe
// pries every version harder; ECHOING PRY adds poise on top.
export function groundPlan(sim, enemy) {
  const dirs = [[1, 0, "E"], [-1, 0, "W"], [0, 1, "S"], [0, -1, "N"],
    [1, 1, "SE"], [-1, 1, "SW"], [1, -1, "NE"], [-1, -1, "NW"]];
  const axe = sim.gear.includes("iceaxe");
  const echo = hasSynergy(sim.gear, "echoing");
  let best = null;
  for (const [dx, dy, dir] of dirs) {
    const x = sim.player.x + dx, y = sim.player.y + dy;
    const t = tileAt(sim.pass, x, y);
    let plan = null;
    if (t === TILE.GRAVEL) plan = { name: "SCREE KICK", dmg: 3, poise: 5, spent: TILE.FLOOR, what: "gravel " + dir };
    else if (t === TILE.HIGH) plan = { name: "ROCK DROP", dmg: 5, poise: 3, spent: TILE.FLOOR, what: "high rock " + dir };
    else if (t === TILE.ICE) plan = sim.gear.includes("crampons")
      ? { name: "ICE SHARD", dmg: 2, poise: 5, spent: TILE.FLOOR, what: "ice " + dir + " (Crampons grip)" }
      : { name: "ICE SHARD", dmg: 1, poise: 3, spent: TILE.FLOOR, what: "ice " + dir + " (no Crampons: weak)" };
    else if (t === TILE.CREVASSE) plan = sim.gear.includes("rope")
      ? { name: "CREVASSE SHOVE", dmg: 6, poise: 4, spent: TILE.FLOOR, what: "crevasse " + dir + " (Rope anchors you)" }
      : { name: "CREVASSE SHOVE", dmg: 2, poise: 2, spent: TILE.FLOOR, what: "crevasse " + dir + " (no Rope: risky, weak)" };
    else if (t === TILE.LANDSLIDE) plan = { name: "DEBRIS PRY", dmg: 4, poise: 5, spent: TILE.GRAVEL, what: "landslide debris " + dir };
    else if (t === TILE.WALL) plan = { name: "LOOSE STONES", dmg: 2, poise: 3, spent: null, what: "rock face " + dir };
    if (!plan) continue;
    if (axe) { plan.dmg += 2; plan.poise += 2; }
    if (echo) plan.poise += 2;
    plan.x = x; plan.y = y; plan.tile = t;
    plan.score = plan.dmg + plan.poise * 1.2;
    if (!best || plan.score > best.score) best = plan;
  }
  if (!best) {
    best = { name: "LOOSE STONES", dmg: 1, poise: 2, spent: null, what: "trail stones at your feet", x: sim.player.x, y: sim.player.y, tile: TILE.FLOOR };
    if (axe) { best.dmg += 1; best.poise += 1; }
    if (echo) best.poise += 2;
  }
  return best;
}

// The readied gear trick: G cycles it among carried gear, so choice 3
// is whichever tool you last readied — not a fixed priority list.
export function readiedGearId(state) {
  if (state.readiedGear && state.gear.includes(state.readiedGear)) return state.readiedGear;
  return state.gear[0] || null;
}

export function cycleReadiedGear(state) {
  if (!state.gear.length) return null;
  const cur = readiedGearId(state);
  const next = state.gear[(state.gear.indexOf(cur) + 1) % state.gear.length];
  state.readiedGear = next;
  state.log.unshift("Readied: " + GEAR[next].trick + " (" + GEAR[next].name + "). Press 3 in a fight to use it.");
  return next;
}

export function gearTrickCost(state) {
  return hasSynergy(state.gear, "guided") ? 2 : 3;
}

const TRICKS = {
  lantern: { dmg: 1, poise: 2, text: "blind: cancels intent" },
  crampons: { dmg: 4, poise: 3, text: "slows 2 turns" },
  rope: { dmg: 3, poise: 3, text: "slows 1 turn" },
  iceaxe: { dmg: 5, poise: 3, text: "slows 1 turn" },
  cloak: { dmg: 2, poise: 2, text: "halves intent, no shove" },
  horn: { dmg: 1, poise: 6, text: "startle: intent −2" },
};

export function gearTrickLabel(state) {
  const id = readiedGearId(state);
  if (!id) return "no gear carried — find some first";
  const trick = TRICKS[id];
  const poise = trick.poise + (id === "horn" && hasSynergy(state.gear, "echoing") ? 3 : 0);
  return GEAR[id].trick + " (" + GEAR[id].glyph + ") — " + trick.text +
    " · cost " + gearTrickCost(state) + (state.gear.length > 1 ? " · G cycles" : "");
}

// ---------------------------------------------------------------------
// The one simulation behind both the printed forecast and the real
// resolution. It works on copies and reports everything that would
// happen: damage, poise, break, the intent's exact cost, where you end
// up standing, and your energy after the turn's +1.
export function simulateChoice(state, enemy, choice) {
  const sim = {
    pass: state.pass, turn: state.turn, gear: state.gear.slice(),
    playerRegion: state.playerRegion,
    player: { x: state.player.x, y: state.player.y, hp: state.player.hp, energy: state.player.energy, maxEnergy: state.player.maxEnergy },
  };
  const foe = {
    id: enemy.id, name: enemy.name, x: enemy.x, y: enemy.y,
    hp: enemy.hp, maxHp: enemy.maxHp, poise: enemy.poise, maxPoise: enemy.maxPoise,
    blinded: enemy.blinded || 0, slowed: enemy.slowed || 0, intentOffset: enemy.intentOffset,
  };
  const intent = intentFor(enemy, state.turn);
  const out = {
    choice, blocked: null, intent,
    foeHpBefore: foe.hp, poiseBefore: foe.poise,
    playerHpBefore: sim.player.hp, energyBefore: sim.player.energy,
    from: { x: sim.player.x, y: sim.player.y },
    dmg: 0, poiseDmg: 0, broke: false, foeDead: false, playerDead: false,
    cost: 0, spentTile: null, logs: [], intentNote: "", moveNote: "stay put",
    title: "", detail: "",
  };
  const log = (line) => out.logs.push(line);
  let brace = false, cloakFlare = false, startled = 0;

  if (choice === 1) {
    const strike = strikeDamage(sim, foe);
    out.title = "DIRECT STRIKE";
    out.detail = strike.dmg + " dmg" +
      (strike.windNote ? " (" + strike.windNote + ")" : "") +
      (strike.dark ? " (dark: aim spoiled)" : "") +
      (strike.glint ? " (glint +1)" : "");
    out.dmg = strike.dmg; out.poiseDmg = strike.poise;
    log("You STRIKE for " + strike.dmg + (strike.windNote ? " — your blow " + strike.windNote : "") + ".");
  } else if (choice === 2) {
    const plan = bracePlan(sim, foe);
    out.title = "TAKE TERRAIN & BRACE";
    out.detail = plan.label;
    if (plan.spot) {
      sim.player.x = plan.spot.x; sim.player.y = plan.spot.y;
      out.moveNote = "step to " + tileWord(tileAt(sim.pass, plan.spot.x, plan.spot.y)) + ", no shove";
      log("You step onto " + tileWord(tileAt(sim.pass, plan.spot.x, plan.spot.y)) + " and brace.");
    } else {
      log("No better ground beside you — you brace where you stand.");
    }
    out.dmg = plan.jab;
    out.poiseDmg = tileAt(sim.pass, sim.player.x, sim.player.y) === TILE.HIGH ? 2 : 1;
    brace = true;
    const bank = hasSynergy(sim.gear, "guided") ? 2 : 1;
    sim.player.energy = Math.min(sim.player.maxEnergy, sim.player.energy + bank);
    log("Guarding jab: " + plan.jab + " damage. Energy +" + bank + " banked.");
  } else if (choice === 3) {
    const id = readiedGearId(state);
    out.title = "GEAR TRICK";
    if (!id) { out.blocked = "You carry no gear yet — find Crampons, a Lantern, a Rope or better first."; return finishSim(out, sim, foe); }
    out.cost = gearTrickCost(state);
    if (sim.player.energy < out.cost) {
      out.blocked = "Not enough energy for " + GEAR[id].trick + " (need " + out.cost + ", have " + sim.player.energy + ").";
      return finishSim(out, sim, foe);
    }
    sim.player.energy -= out.cost;
    const trick = TRICKS[id];
    out.detail = gearTrickLabel(state);
    out.dmg = trick.dmg;
    out.poiseDmg = trick.poise + (id === "horn" && hasSynergy(sim.gear, "echoing") ? 3 : 0);
    if (id === "lantern") foe.blinded = 1;
    if (id === "crampons") foe.slowed = Math.max(foe.slowed, 2);
    if (id === "rope" || id === "iceaxe") foe.slowed = Math.max(foe.slowed, 1);
    if (id === "cloak") cloakFlare = true;
    if (id === "horn") startled = 2;
    log(GEAR[id].trick.toUpperCase() + "! " + trick.dmg + " damage — " + trick.text + ".");
  } else if (choice === 4) {
    const plan = groundPlan(sim, foe);
    out.title = "USE THE GROUND — " + plan.name;
    out.cost = 2;
    if (sim.player.energy < out.cost) {
      out.blocked = "Not enough energy to work the ground (need 2, have " + sim.player.energy + ").";
      return finishSim(out, sim, foe);
    }
    sim.player.energy -= out.cost;
    out.detail = plan.what + (plan.spent ? " spent" : "") + " · cost 2, exposed";
    out.dmg = plan.dmg; out.poiseDmg = plan.poise;
    if (plan.spent) out.spentTile = { x: plan.x, y: plan.y, becomes: plan.spent };
    log(plan.name + " (" + plan.what + ")! " + plan.dmg + " damage, " + plan.poise + " poise.");
  } else {
    out.blocked = "No such choice.";
    return finishSim(out, sim, foe);
  }

  // Your blow lands; poise may break before the enemy answers.
  foe.hp -= out.dmg;
  if (foe.hp > 0 && out.poiseDmg >= foe.poise) {
    out.broke = true;
    out.dmg += 4;
    foe.hp -= 4;
    foe.poise = foe.maxPoise;
    log("POISE BREAK! " + foe.name + " staggers: +4 damage and its " + intent.id.toUpperCase() + " is cancelled. Poise refills to " + foe.maxPoise + ".");
  } else if (foe.hp > 0) {
    foe.poise -= out.poiseDmg;
  }
  if (foe.hp <= 0) {
    out.foeDead = true;
    out.intentNote = "foe defeated";
    log(foe.name + " is defeated! The trail is clear.");
    return finishSim(out, sim, foe);
  }
  if (out.broke) {
    out.intentNote = "intent cancelled by break";
    return finishSim(out, sim, foe);
  }

  // The enemy answers with its telegraphed intent.
  if (foe.blinded > 0) {
    foe.blinded--;
    out.intentNote = "intent cancelled (blind)";
    log(foe.name + " is blinded by lantern light and loses its turn!");
    return finishSim(out, sim, foe);
  }
  const playerTile = tileAt(sim.pass, sim.player.x, sim.player.y);
  const enemyTile = out.spentTile && out.spentTile.x === foe.x && out.spentTile.y === foe.y
    ? out.spentTile.becomes : tileAt(sim.pass, foe.x, foe.y);
  if (intent.id === "guard") {
    foe.hp = Math.min(foe.maxHp, foe.hp + 3);
    foe.poise = Math.min(foe.maxPoise, foe.poise + 3);
    out.intentNote = "foe guards +3 HP/+3 poise";
    log(foe.name + " GUARDS and recovers +3 HP, +3 poise (HP " + foe.hp + ", poise " + foe.poise + ").");
    return finishSim(out, sim, foe);
  }
  let dmg = intent.damage;
  if (intent.id === "charge" && (playerTile === TILE.GRAVEL || enemyTile === TILE.GRAVEL)) {
    dmg = 0;
    log(foe.name + " CHARGES — and skids out on the gravel! No damage.");
  }
  if ((intent.id === "strike" || intent.id === "charge") && dmg > 0) {
    const swing = windAlignment(windAt(sim.turn), foe, sim.player);
    if (swing > 0 && sim.gear.includes("cloak")) {
      log("Your Storm Cloak spills the wind — no downwind bonus.");
    } else if (swing !== 0) {
      dmg = Math.max(0, dmg + swing);
      log(swing > 0 ? "The wind carries the blow in (+1 damage)." : "The blow fights the wind (−1 damage).");
    }
  }
  if (playerTile === TILE.HIGH && dmg > 0) dmg = Math.max(0, dmg - 3);
  if (sim.pass.darkRegion === sim.playerRegion && !sim.gear.includes("lantern") && dmg > 0) {
    dmg += 1;
    log("Darkness! Without a Lantern you misjudge the blow (+1 damage).");
  }
  if (startled > 0 && dmg > 0) {
    dmg = Math.max(0, dmg - startled);
    log("Startled by the horn, the blow lands weak (−2 damage).");
  }
  if ((brace || cloakFlare) && dmg > 0) dmg = Math.ceil(dmg / 2);
  sim.player.hp -= dmg;
  out.intentDamage = dmg;
  log(foe.name + " uses " + intent.id.toUpperCase() + " — you take " + dmg + " damage.");
  out.intentNote = intent.id.toUpperCase() + " for " + dmg;

  // A CHARGE or CALL WIND rides a gust that shoves you downwind.
  if (intent.id === "charge" || intent.id === "wind") {
    const wind = windAt(sim.turn);
    if (hasSynergy(sim.gear, "anchored")) {
      log("ANCHORED TRAVERSE! Crampons and Rope hold you against the " + wind.name + " gust.");
      out.intentNote += ", no shove";
    } else if (playerTile === TILE.GRAVEL) {
      log("Gravel footing! The " + wind.name + " gust cannot move you.");
      out.intentNote += ", no shove";
    } else if (brace) {
      log("Braced! You lean into the " + wind.name + " gust and hold your ground.");
      out.intentNote += ", no shove";
    } else if (cloakFlare) {
      log("Cloak flared! The " + wind.name + " gust spills around you.");
      out.intentNote += ", no shove";
    } else {
      const landing = gustLanding(sim);
      if (landing.blocked) {
        log("The " + wind.name + " gust slams you — but " + landing.note + ".");
        out.intentNote += ", shove blocked";
      } else {
        sim.player.x = landing.x; sim.player.y = landing.y;
        out.moveNote = "shoved " + wind.name + " onto " + tileWord(landing.tile) +
          (landing.cost > 0 ? " (+" + landing.cost + ")" : "");
        log("The gust shoves you " + wind.name + " onto " + tileWord(landing.tile) + "!");
        if (landing.cost > 0) {
          sim.player.hp -= landing.cost;
          log("The landing hurts: " + landing.note + ".");
        }
        out.intentNote += " + gust";
      }
    }
  }
  return finishSim(out, sim, foe);
}

function finishSim(out, sim, foe) {
  if (!out.blocked) {
    // Every encounter turn ends with +1 energy, whatever you chose.
    sim.player.energy = Math.min(sim.player.maxEnergy, sim.player.energy + 1);
  }
  out.foeHpAfter = Math.max(0, foe.hp);
  out.poiseAfter = foe.poise;
  out.playerHpAfter = Math.max(0, sim.player.hp);
  out.playerDead = sim.player.hp <= 0;
  out.energyAfter = sim.player.energy;
  out.to = { x: sim.player.x, y: sim.player.y };
  out.simPlayer = sim.player;
  out.simFoe = foe;
  return out;
}

// The one-line exact forecast printed under each choice button.
export function forecastLine(f) {
  if (f.blocked) return "exact forecast: cannot — " + f.blocked;
  const poise = f.broke
    ? "poise " + f.poiseBefore + "→" + f.poiseAfter + " BREAK (+4 dmg)"
    : "poise " + f.poiseBefore + "→" + f.poiseAfter;
  return "exact: foe " + f.foeHpBefore + "→" + f.foeHpAfter + " HP · " + poise +
    " · you " + f.playerHpBefore + "→" + f.playerHpAfter + " HP" +
    " · energy " + f.energyBefore + "→" + f.energyAfter +
    " · " + f.moveNote + " · " + f.intentNote;
}

// The mountain's verdict on each choice, read off the same four
// simulations the forecasts print. One loud tag per button so the
// trade-off is legible at a glance: what kills, what breaks poise,
// what cancels the intent, what is safest, and what will hurt.
// Tags are computed, never scripted — change the ground, the wind or
// the pack and the verdicts move with the arithmetic.
export function choiceVerdicts(state, enemy) {
  const sims = [1, 2, 3, 4].map((n) => simulateChoice(state, enemy, n));
  const open = sims.filter((f) => !f.blocked);
  const mostDamage = open.length ? Math.max(...open.map((f) => f.dmg)) : 0;
  const leastHurt = open.length
    ? Math.min(...open.map((f) => f.playerHpBefore - f.playerHpAfter)) : 0;
  return sims.map((f) => {
    if (f.blocked) return { choice: f.choice, tag: "✕ CANNOT", tone: "bad" };
    const hurt = f.playerHpBefore - f.playerHpAfter;
    const shoved = f.to.x !== f.from.x || f.to.y !== f.from.y;
    if (f.playerDead) return { choice: f.choice, tag: "☠ YOU DIE", tone: "bad" };
    if (f.foeDead) return { choice: f.choice, tag: "★ KILLS IT", tone: "good" };
    if (f.broke) return { choice: f.choice, tag: "★ BREAKS POISE — intent cancelled", tone: "good" };
    if (/cancelled/.test(f.intentNote)) return { choice: f.choice, tag: "★ CANCELS INTENT", tone: "good" };
    if (hurt === leastHurt && hurt <= 1 && f.dmg < mostDamage) {
      return { choice: f.choice, tag: "◆ SAFEST — hold your ground", tone: "good" };
    }
    if (f.dmg === mostDamage && hurt >= 3) {
      return { choice: f.choice, tag: "▲ MOST DAMAGE, but −" + hurt + " HP" + (shoved ? " + shoved" : ""), tone: "warn" };
    }
    if (hurt >= 3) {
      return { choice: f.choice, tag: "▼ RISKY — −" + hurt + " HP" + (shoved ? ", gust shoves you" : ""), tone: "bad" };
    }
    if (f.dmg === mostDamage) return { choice: f.choice, tag: "▲ MOST DAMAGE", tone: "warn" };
    return { choice: f.choice, tag: "◆ STEADY — −" + hurt + " HP", tone: "neutral" };
  });
}

// Apply a simulated choice to the real state. This is the only way the
// four choices resolve, so forecast and outcome share every number.
export function applyChoice(state, choice) {
  const enemy = currentEnemy(state);
  if (!enemy) return null;
  const f = simulateChoice(state, enemy, choice);
  if (f.blocked) {
    state.log.unshift(f.blocked);
    return f;
  }
  state.player.x = f.simPlayer.x;
  state.player.y = f.simPlayer.y;
  state.player.hp = f.simPlayer.hp;
  state.player.energy = f.simPlayer.energy;
  state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
  enemy.hp = f.simFoe.hp;
  enemy.poise = f.simFoe.poise;
  enemy.blinded = f.simFoe.blinded;
  enemy.slowed = f.simFoe.slowed;
  if (f.spentTile) state.pass.grid[f.spentTile.y][f.spentTile.x] = f.spentTile.becomes;
  for (let i = f.logs.length - 1; i >= 0; i--) state.log.unshift(f.logs[i]);
  if (f.foeDead) {
    enemy.alive = false;
    state.kills++;
    state.encounter = null;
    if (enemy.isBeast) state.onObjectiveDone("The Beast is driven out!");
  }
  state.turn++;
  state.afterPlayerTurn();
  return f;
}

export function chooseStrike(state) { return applyChoice(state, 1); }
export function chooseTerrainGuard(state) { return applyChoice(state, 2); }
export function chooseGearTrick(state) { return applyChoice(state, 3); }
export function chooseGround(state) { return applyChoice(state, 4); }
