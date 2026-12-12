// quest-clues.js — picks the one quest for a seed and writes its true clue.
// The clue always names the real destination region and the real gear needed.

import { makeRng } from "./seeded-rng.js";
import { ALL_GEAR_IDS, GEAR, REGION_NAMES, TILE, findPathTiles, regionCenter, regionIndexAt } from "./pass-builder.js";

export const QUEST_TYPES = ["relic", "curse", "beast"];

export function buildQuest(pass) {
  const rng = makeRng("quest:" + pass.seed);
  const type = rng.pick(QUEST_TYPES);
  const region = rng.pick([8, 8, 7, 5]);
  pass.questRegion = region;
  const neededGear = rng.pick(["crampons", "lantern", "rope"]);
  const regionName = REGION_NAMES[region];
  const gearName = GEAR[neededGear].name;
  let name, clue, target;
  if (type === "relic") {
    name = "Recover the Sunspire Relic";
    clue = "Clue: the Relic (R) glints in Region " + (region + 1) + " — " + regionName +
      ". Bring the " + gearName + ": " + GEAR[neededGear].guards + " guard the way.";
    target = regionCenter(region);
    pass.grid[target.y][target.x] = TILE.RELIC;
  } else if (type === "curse") {
    name = "Break the Pass Curse";
    clue = "Clue: the Curse Stone (C) waits in Region " + (region + 1) + " — " + regionName +
      ". Only the " + gearName + " can break it. Find that gear first.";
    target = regionCenter(region);
    pass.grid[target.y][target.x] = TILE.CURSE;
  } else {
    name = "Drive Out the Pass Beast";
    clue = "Clue: the Beast (B) lairs in Region " + (region + 1) + " — " + regionName +
      ". Bring the " + gearName + " for the fight: " + GEAR[neededGear].guards + " favour it.";
    target = regionCenter(region);
    pass.enemies.push({
      id: 900, kind: "beast", glyph: "B", name: "Pass Beast",
      x: target.x, y: target.y, hp: 30, maxHp: 30, poise: 16, maxPoise: 16,
      intentOffset: rng.int(0, 3), aggressive: true, slowed: 0, blinded: 0, alive: true, isBeast: true,
    });
  }
  // The needed hazard really exists on the road into the quest region.
  ensureHazard(pass, region, neededGear, rng);
  return {
    type, name, clue, region, regionName, neededGear, target,
    step: "Reach Region " + (region + 1) + " — " + regionName,
    objectiveDone: false,
  };
}

function ensureHazard(pass, region, gearId, rng) {
  const rx = region % 3, ry = Math.floor(region / 3);
  const tile = gearId === "crampons" ? TILE.ICE : gearId === "rope" ? TILE.CREVASSE : null;
  if (tile) {
    let placed = 0;
    for (let tries = 0; tries < 200 && placed < 5; tries++) {
      const x = rx * 18 + rng.int(1, 16);
      const y = ry * 12 + rng.int(1, 10);
      if (pass.grid[y][x] === TILE.FLOOR) { pass.grid[y][x] = tile; placed++; }
    }
  } else {
    pass.darkRegion = region;
  }
}

// The clue route: a real walk from the player to the quest objective (or
// home to the Exit once the objective is done), cut down to the stretch
// inside the player's current region plus the gate that leaves it. The
// renderer paints arrows on those tiles; the quest panel names the gate.
const ARROW_FOR = { "1,0": "→", "-1,0": "←", "0,1": "↓", "0,-1": "↑" };

function edgeWord(fromRegion, toRegion) {
  const dx = (toRegion % 3) - (fromRegion % 3);
  const dy = Math.floor(toRegion / 3) - Math.floor(fromRegion / 3);
  if (dx > 0) return "east";
  if (dx < 0) return "west";
  if (dy > 0) return "south";
  return "north";
}

export function routeInfo(state) {
  const quest = state.quest;
  const home = quest.objectiveDone;
  const goal = home ? { x: state.pass.start.x - 1, y: state.pass.start.y } : quest.target;
  const goalRegion = home ? 0 : quest.region;
  const here = state.playerRegion;
  let tiles = findPathTiles(state.pass, state.player, goal, state.gear);
  let needsGear = false;
  if (!tiles) {
    // No walk with the gear in hand (a crevasse bars the way): still show
    // the true line of gates, and let the panel say gear is missing.
    tiles = findPathTiles(state.pass, state.player, goal, ALL_GEAR_IDS);
    needsGear = !!tiles;
  }
  if (!tiles) return null;
  const arrows = new Map();
  let gate = null;
  let nextRegion = null;
  for (let i = 0; i < tiles.length - 1; i++) {
    const t = tiles[i];
    const n = tiles[i + 1];
    if (regionIndexAt(t.x, t.y) !== here) break;
    if (regionIndexAt(n.x, n.y) !== here) {
      // The step out of this region: the gate is whichever of the two
      // tiles carries the + (border tiles belong to one side or the other),
      // and the far tile's region is where the route goes next.
      const gateTile = state.pass.grid[t.y][t.x] === TILE.GATE ? t : n;
      gate = { x: gateTile.x, y: gateTile.y };
      nextRegion = regionIndexAt(n.x, n.y);
      arrows.set(t.x + "," + t.y, ARROW_FOR[(n.x - t.x) + "," + (n.y - t.y)]);
      break;
    }
    arrows.set(t.x + "," + t.y, ARROW_FOR[(n.x - t.x) + "," + (n.y - t.y)]);
  }
  let line;
  if (here === goalRegion) {
    line = home
      ? "ROUTE: follow the arrows to the Exit (>) — home is in this region."
      : "ROUTE: you stand in Region " + (here + 1) + " — follow the arrows to the objective.";
  } else if (gate) {
    line = "ROUTE: follow the arrows to the " + edgeWord(here, nextRegion) + " gate (+) of Region " + (here + 1) +
      " → Region " + (nextRegion + 1) + " — " + REGION_NAMES[nextRegion] +
      (home ? " (way home)" : " (toward Region " + (goalRegion + 1) + ")") + ".";
  } else {
    line = "ROUTE: follow the arrows across Region " + (here + 1) + ".";
  }
  if (needsGear) line += " (a hazard on this line needs gear you lack)";
  return { arrows, gate, nextRegion, goalRegion, home, needsGear, line, tiles };
}

export function questStepText(quest, state) {
  if (state.finished) return state.won ? "Quest complete — you made it home." : "The run has ended.";
  if (quest.objectiveDone) return "Objective done! Return to the Exit (>) in Region 1 — Trailhead Hollow.";
  if (quest.type === "relic") return state.carryingRelic ? "Relic in hand — return to the Exit (>)." : "Reach the Relic (R) in Region " + (quest.region + 1) + " and take it.";
  if (quest.type === "curse") return "Stand on the Curse Stone (C) in Region " + (quest.region + 1) + " carrying the " + GEAR[quest.neededGear].name + ".";
  return "Defeat the Beast (B) in Region " + (quest.region + 1) + ".";
}
