// quest-clues.js — picks the one quest for a seed and writes its true clue.
// The clue always names the real destination region and the real gear needed.

import { makeRng } from "./seeded-rng.js";
import { GEAR, REGION_NAMES, TILE, regionCenter } from "./pass-builder.js";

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
      x: target.x, y: target.y, hp: 30, maxHp: 30,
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

export function questStepText(quest, state) {
  if (state.finished) return state.won ? "Quest complete — you made it home." : "The run has ended.";
  if (quest.objectiveDone) return "Objective done! Return to the Exit (>) in Region 1 — Trailhead Hollow.";
  if (quest.type === "relic") return state.carryingRelic ? "Relic in hand — return to the Exit (>)." : "Reach the Relic (R) in Region " + (quest.region + 1) + " and take it.";
  if (quest.type === "curse") return "Stand on the Curse Stone (C) in Region " + (quest.region + 1) + " carrying the " + GEAR[quest.neededGear].name + ".";
  return "Defeat the Beast (B) in Region " + (quest.region + 1) + ".";
}
