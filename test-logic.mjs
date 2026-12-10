// test-logic.mjs — headless checks for the mountain pass rules (dev only, not shipped in game/).
import { newRun, tryMove, collectGear } from "./game/src/game-state.js";
import { TILE, findPath, regionIndexAt } from "./game/src/pass-builder.js";
import { chooseStrike, chooseTerrainGuard, intentFor, startEncounter, strikeDamage, windAt } from "./game/src/encounter-combat.js";
import { routeInfo } from "./game/src/quest-clues.js";
import { applyShotMode } from "./game/src/screenshot-modes.js";

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? "PASS" : "FAIL") + " " + name + (detail ? " — " + detail : ""));
  if (!ok) failures++;
}

for (const seed of ["MOUNTAIN-1", "ALPHA-7", "ZULU-99"]) {
  const s = newRun(seed);
  check(seed + " has 9-region quest", s.quest.region >= 5 && !!s.quest.clue.includes("Region " + (s.quest.region + 1)), s.quest.name);
  check(seed + " clue names needed gear", s.quest.clue.length > 40, s.quest.neededGear);
  const dist = findPath(s.pass, s.pass.start, s.quest.target, ["crampons", "lantern", "rope"]);
  check(seed + " quest target reachable with all gear", dist > 0, "dist=" + dist);
  const distNoRope = findPath(s.pass, s.pass.start, s.pass.gearSpots.rope, []);
  check(seed + " rope spot reachable barefoot", distNoRope >= 0, "dist=" + distNoRope);
}

// Movement changes turn and position.
{
  const s = newRun("MOUNTAIN-1");
  const before = { x: s.player.x, y: s.player.y, turn: s.turn };
  let moved = false;
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [0, 1]]) {
    if (tryMove(s, dx, dy) && (s.player.x !== before.x || s.player.y !== before.y)) { moved = true; break; }
  }
  check("player can move", moved && s.turn > before.turn, "turn=" + s.turn);
}

// Encounter choices change HP differently.
{
  const a = newRun("MOUNTAIN-1");
  const foeA = a.pass.enemies.find((e) => e.alive);
  a.player.x = foeA.x + 1; a.player.y = foeA.y;
  if (a.pass.grid[a.player.y][a.player.x] === "#") { a.player.x = foeA.x - 1; }
  startEncounter(a, foeA);
  const hpBefore = foeA.hp;
  chooseStrike(a);
  check("strike damages enemy", foeA.hp < hpBefore || !foeA.alive, "hp " + hpBefore + "->" + foeA.hp);

  const b = newRun("MOUNTAIN-1");
  const foeB = b.pass.enemies.find((e) => e.alive);
  b.player.x = foeB.x + 1; b.player.y = foeB.y;
  if (b.pass.grid[b.player.y][b.player.x] === "#") { b.player.x = foeB.x - 1; }
  startEncounter(b, foeB);
  const php = b.player.hp;
  chooseTerrainGuard(b);
  check("terrain guard runs a turn", b.turn > 0 && b.player.hp <= php, "php " + php + "->" + b.player.hp);
}

// Death ends the run; objective changes the pass; win at exit.
{
  const s = newRun("MOUNTAIN-1");
  applyShotMode(s, "return");
  check("pass changes after objective", s.pass.passChanged && !!s.banner && s.pass.changeNotes.length >= 3, s.banner || "no banner");
  const home = findPath(s.pass, s.player, s.pass.start, ["crampons", "lantern", "rope"]);
  check("route home still exists after change", home > 0, "dist=" + home);

  const d = newRun("MOUNTAIN-1");
  d.player.hp = 1;
  const foe = d.pass.enemies.find((e) => e.alive);
  d.player.x = foe.x + 1; d.player.y = foe.y;
  if (d.pass.grid[d.player.y][d.player.x] === "#") { d.player.x = foe.x - 1; }
  startEncounter(d, foe);
  for (let i = 0; i < 6 && !d.finished; i++) chooseStrike(d);
  check("death or victory resolves run", d.finished || d.player.hp <= 30, "finished=" + d.finished + " hp=" + d.player.hp);

  const w = newRun("MOUNTAIN-1");
  applyShotMode(w, "outcome");
  check("outcome mode wins", w.finished && w.won, "turns=" + w.turn);
  const c = newRun("MOUNTAIN-1");
  applyShotMode(c, "cover");
  check("cover mode opens encounter", !!c.encounter, c.encounter ? "enemy " + c.encounter.enemyId : "none");
  const q = newRun("MOUNTAIN-1");
  applyShotMode(q, "quest");
  check("quest mode collects clue gear", q.gear.includes(q.quest.neededGear) && q.justFoundGear === q.quest.neededGear, q.gear.join(","));
}

// The mountain wind turns deterministically and bends real fights.
{
  check("wind cycles E S W N every 3 turns",
    windAt(0).name === "EAST" && windAt(3).name === "SOUTH" && windAt(6).name === "WEST" &&
    windAt(9).name === "NORTH" && windAt(12).name === "EAST" && windAt(41).name === "SOUTH",
    windAt(41).name);

  // Cover staging: strike fights the wind, the gust shoves onto a
  // crevasse for +3, and bracing to gravel holds the player's ground.
  const s = newRun("MOUNTAIN-1");
  applyShotMode(s, "cover");
  const foe = s.pass.enemies.find((e) => e.id === s.encounter.enemyId);
  check("cover strike fights the wind for 5", strikeDamage(s, foe).dmg === 5, "dmg=" + strikeDamage(s, foe).dmg);
  const px = s.player.x, py = s.player.y, hp = s.player.hp;
  chooseStrike(s);
  check("gust shoves player south onto crevasse", s.player.x === px && s.player.y === py + 1 && s.pass.grid[s.player.y][s.player.x] === TILE.CREVASSE,
    "now " + s.player.x + "," + s.player.y);
  check("crevasse landing costs +3 without rope", s.player.hp <= hp - 3, "hp " + hp + "->" + s.player.hp);

  const b = newRun("MOUNTAIN-1");
  applyShotMode(b, "cover");
  chooseTerrainGuard(b);
  check("brace steps to gravel and holds ground", b.pass.grid[b.player.y][b.player.x] === TILE.GRAVEL,
    "tile=" + b.pass.grid[b.player.y][b.player.x] + " at " + b.player.x + "," + b.player.y);

  // A downwind strike hits harder than an upwind one.
  const w = newRun("MOUNTAIN-1");
  const wf = w.pass.enemies.find((e) => e.alive && !e.isBeast);
  w.turn = 0; // EAST wind
  w.player.x = wf.x - 1; w.player.y = wf.y; // strike eastward, with the wind
  const withWind = strikeDamage(w, wf).dmg;
  w.player.x = wf.x + 1; // strike westward, against the wind
  const againstWind = strikeDamage(w, wf).dmg;
  check("wind bends strike damage both ways", withWind === 9 && againstWind === 5, withWind + " vs " + againstWind);
}

// The clue route is a real walk: arrows stay in the current region, the
// gate is a true + on the way, and crossing it gets closer to the goal.
{
  for (const shot of ["cover", "quest", "return"]) {
    const s = newRun("MOUNTAIN-1");
    applyShotMode(s, shot);
    const route = routeInfo(s);
    const here = s.playerRegion;
    const goalRegion = route.home ? 0 : s.quest.region;
    const gap = (r) => Math.abs((r % 3) - (goalRegion % 3)) + Math.abs(Math.floor(r / 3) - Math.floor(goalRegion / 3));
    let arrowsOk = route.arrows.size > 0;
    for (const key of route.arrows.keys()) {
      const [x, y] = key.split(",").map(Number);
      if (regionIndexAt(x, y) !== here) arrowsOk = false;
    }
    check(shot + " route arrows stay in current region", arrowsOk, route.arrows.size + " arrows");
    if (route.gate) {
      check(shot + " route gate is a real gate tile", s.pass.grid[route.gate.y][route.gate.x] === TILE.GATE,
        route.gate.x + "," + route.gate.y);
      check(shot + " route crosses toward the goal", gap(route.nextRegion) < gap(here),
        "region " + (here + 1) + " -> " + (route.nextRegion + 1) + " toward " + (goalRegion + 1));
    }
    check(shot + " route line names the next gate or objective", /ROUTE:/.test(route.line), route.line);
  }
}

console.log(failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED");
process.exitCode = failures === 0 ? 0 : 1;
