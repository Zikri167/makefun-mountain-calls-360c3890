// screenshot-modes.js — ?shot= modes that stage real game states for photos.
// Each mode drives the game's own functions (move, collect, fight, finish),
// never a pasted picture, so screenshots show the true rules at work:
// cover = a poise-break decision, quest = a full-pack swap decision,
// return = the changed pass measured, outcome = the run's report card.

import { collectGear, completeObjective, finishRun } from "./game-state.js";
import { startEncounter } from "./encounter-combat.js";
import { TILE } from "./pass-builder.js";

export function applyShotMode(state, shot) {
  if (shot === "cover") {
    // Mid-encounter with the wind against the player: at turn 41 the
    // mountain wind blows SOUTH and the enemy is about to CALL WIND, so
    // a direct strike fights the wind and the gust would shove the
    // player south onto a crevasse the missing Rope cannot save them
    // from — while the gravel scree east of the player is a poise tool:
    // choice 4 kicks it, breaks the troll's last 5 poise, and cancels
    // the intent outright. Lantern+Crampons glint in the pack. Every
    // forecast on the panel is the game's own arithmetic for this spot.
    collectGear(state, "lantern");
    collectGear(state, "crampons");
    state.readiedGear = "lantern";
    const enemy = state.pass.enemies.find((e) => e.alive && e.kind === "troll")
      || state.pass.enemies.find((e) => e.alive && !e.isBeast);
    // Stage the fight on a clean patch of Region 2: troll on gravel to
    // the north, player on high ground, crevasse at the player's back
    // (the gust landing), scree gravel east for Brace / the scree kick.
    let spot = null;
    for (let y = 4; y <= 8 && !spot; y++) {
      for (let x = 21; x <= 32 && !spot; x++) {
        const cells = [[x, y - 1], [x, y], [x, y + 1], [x + 1, y]];
        const clear = cells.every(([cx, cy]) => {
          const t = state.pass.grid[cy][cx];
          const gearThere = Object.values(state.pass.gearSpots).some((g) => !g.taken && g.x === cx && g.y === cy);
          const foeThere = state.pass.enemies.some((e) => e !== enemy && e.alive && e.x === cx && e.y === cy);
          return t !== TILE.GATE && t !== TILE.EXIT && !gearThere && !foeThere;
        });
        if (clear) spot = { x, y };
      }
    }
    enemy.x = spot.x; enemy.y = spot.y - 1;
    state.pass.grid[enemy.y][enemy.x] = TILE.GRAVEL;
    state.player.x = spot.x; state.player.y = spot.y;
    state.pass.grid[spot.y][spot.x] = TILE.HIGH;
    state.pass.grid[spot.y + 1][spot.x] = TILE.CREVASSE;
    state.pass.grid[spot.y][spot.x + 1] = TILE.GRAVEL;
    // Intent offset chosen so turn 41 telegraphs CALL WIND.
    enemy.intentOffset = 2;
    state.player.hp = 22; state.player.energy = 7; state.turn = 41;
    state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
    enemy.hp = Math.max(3, enemy.maxHp - 5);
    enemy.poise = 5;
    startEncounter(state, enemy);
    state.log.unshift("Poise 5, wind SOUTH, crevasse behind — kick the scree (4)?");
  } else if (shot === "quest") {
    // The clue gear found — but the pack is already full. Lantern,
    // Crampons and Cloak ride in the three slots (GLINTING EDGE
    // active); the clue's own gear lies at the player's feet and the
    // swap panel prices every slot: guards lost, synergies broken.
    const gearId = state.quest.neededGear;
    for (const id of ["lantern", "crampons", "cloak"]) {
      if (id !== gearId) collectGear(state, id);
    }
    if (state.gear.length < 3) collectGear(state, "horn");
    const spot = state.pass.gearSpots[gearId];
    state.player.x = spot.x; state.player.y = spot.y;
    collectGear(state, gearId); // full pack: opens the swap decision
    state.turn = 18; state.player.hp = 27; state.player.energy = 8;
    state.farthestRegion = Math.max(state.farthestRegion, state.playerRegion);
    state.log.unshift("The clue was true — but the pack is full. What do you leave behind?");
  } else if (shot === "return") {
    // Objective done: the pass has changed for the walk home, every
    // changed tile outlined, the home route measured before and after.
    collectGear(state, "lantern");
    collectGear(state, "crampons");
    collectGear(state, "rope");
    state.player.x = state.quest.target.x; state.player.y = state.quest.target.y;
    state.carryingRelic = state.quest.type === "relic";
    completeObjective(state, "Objective complete!");
    state.justFoundGear = null;
    state.turn = 86; state.player.hp = 19; state.player.energy = 5; state.kills = 3;
    state.farthestRegion = state.quest.region;
    const wolf = state.pass.enemies.find((e) => e.alive && e.glyph === "W");
    if (wolf) {
      wolf.x = Math.min(state.player.x + 4, 52); wolf.y = state.player.y;
      if (state.pass.grid[wolf.y][wolf.x] === TILE.WALL) state.pass.grid[wolf.y][wolf.x] = TILE.FLOOR;
    }
    state.log.unshift("Landslides behind you, wolves ahead. The way home is not the way you came.");
  } else if (shot === "outcome") {
    collectGear(state, "lantern");
    collectGear(state, "crampons");
    collectGear(state, "rope");
    // Run the real objective + changed pass first, so the report card
    // can quote the measured home route, then stand at the Exit.
    state.player.x = state.quest.target.x; state.player.y = state.quest.target.y;
    state.carryingRelic = state.quest.type === "relic";
    completeObjective(state, "Objective complete!");
    state.justFoundGear = null;
    state.player.x = state.pass.start.x - 1; state.player.y = state.pass.start.y;
    state.turn = 124; state.kills = 5; state.farthestRegion = state.quest.region;
    state.player.hp = 11;
    finishRun(state, true);
  }
  return state;
}
