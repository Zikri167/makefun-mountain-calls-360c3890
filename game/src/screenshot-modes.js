// screenshot-modes.js — ?shot= modes that stage real game states for photos.
// Each mode drives the game's own functions (move, collect, fight, finish),
// never a pasted picture, so screenshots show the true rules at work.

import { collectGear, completeObjective, finishRun } from "./game-state.js";
import { startEncounter } from "./encounter-combat.js";
import { TILE } from "./pass-builder.js";

function placeBeside(state, target) {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = target.x + dx, y = target.y + dy;
    const t = state.pass.grid[y] && state.pass.grid[y][x];
    if (t && t !== TILE.WALL && t !== TILE.LANDSLIDE) {
      state.player.x = x; state.player.y = y;
      return true;
    }
  }
  return false;
}

export function applyShotMode(state, shot) {
  if (shot === "cover") {
    // Mid-encounter with the wind against the player: at turn 41 the
    // mountain wind blows SOUTH and the enemy is about to CALL WIND, so
    // a direct strike fights the wind (−2) and the gust would shove the
    // player south onto a crevasse the missing Rope cannot save them
    // from — while a gravel step east braces against both. Every number
    // on the panel is the game's own arithmetic for this exact spot.
    collectGear(state, "lantern");
    collectGear(state, "crampons");
    const enemy = state.pass.enemies.find((e) => e.alive && !e.isBeast);
    state.pass.grid[enemy.y][enemy.x] = TILE.GRAVEL;
    const south = { x: enemy.x, y: enemy.y + 1 };
    const southTile = state.pass.grid[south.y] && state.pass.grid[south.y][south.x];
    if (southTile && southTile !== TILE.WALL && southTile !== TILE.LANDSLIDE) {
      state.player.x = south.x; state.player.y = south.y;
    } else {
      placeBeside(state, enemy);
    }
    state.pass.grid[state.player.y][state.player.x] = TILE.HIGH;
    // The gust's landing tile, one step downwind (south) of the player.
    const landingY = state.player.y + 1;
    if (state.pass.grid[landingY] && state.pass.grid[landingY][state.player.x] !== TILE.WALL) {
      state.pass.grid[landingY][state.player.x] = TILE.CREVASSE;
    }
    // A gravel step beside the player for the brace to take.
    const braceX = state.pass.grid[state.player.y][state.player.x + 1] === TILE.WALL
      ? state.player.x - 1 : state.player.x + 1;
    state.pass.grid[state.player.y][braceX] = TILE.GRAVEL;
    state.player.hp = 22; state.player.energy = 7; state.turn = 41;
    state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
    enemy.hp = Math.max(3, enemy.maxHp - 5);
    startEncounter(state, enemy);
    state.log.unshift("The wind blows SOUTH — and a crevasse waits at your back. Choose!");
  } else if (shot === "quest") {
    // The moment the clue's gear is found, with quest + map on show.
    const gearId = state.quest.neededGear;
    const spot = state.pass.gearSpots[gearId];
    state.player.x = spot.x; state.player.y = spot.y;
    collectGear(state, gearId);
    state.turn = 18; state.player.hp = 27; state.player.energy = 8;
    state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
    state.log.unshift("The clue was true: the " + gearId + " was waiting here. Region " + (state.quest.region + 1) + " next!");
  } else if (shot === "return") {
    // Objective done: the pass has changed for the walk home.
    collectGear(state, state.quest.neededGear);
    state.player.x = state.quest.target.x; state.player.y = state.quest.target.y;
    state.carryingRelic = state.quest.type === "relic";
    completeObjective(state, "Objective complete!");
    state.turn = 86; state.player.hp = 19; state.player.energy = 5; state.kills = 3;
    state.farthestRegion = state.quest.region;
    const wolf = state.pass.enemies.find((e) => e.alive && e.glyph === "W");
    if (wolf) {
      wolf.x = Math.min(state.player.x + 4, 52); wolf.y = state.player.y;
      if (state.pass.grid[wolf.y][wolf.x] === TILE.WALL) state.pass.grid[wolf.y][wolf.x] = TILE.FLOOR;
    }
    state.log.unshift("Landslides behind you, wolves ahead. The way home is not the way you came.");
  } else if (shot === "outcome") {
    collectGear(state, state.quest.neededGear);
    state.quest.objectiveDone = true;
    state.pass.passChanged = true;
    state.player.x = state.pass.start.x - 1; state.player.y = state.pass.start.y;
    state.turn = 124; state.kills = 5; state.farthestRegion = state.quest.region;
    state.player.hp = 11;
    finishRun(state, true);
  }
  return state;
}
