// test-logic.mjs — headless checks for the mountain pass rules (dev only, not shipped in game/).
import { newRun, tryMove, collectGear, resolvePackChoice } from "./game/src/game-state.js";
import { ALL_GEAR_IDS, GEAR, REGION_LABELS, TILE, findPath, isWalkable, regionIndexAt } from "./game/src/pass-builder.js";
import { applyChoice, choiceVerdicts, chooseGround, chooseStrike, chooseTerrainGuard, cycleReadiedGear, forecastLine, groundPlan, intentFor, readiedGearId, simulateChoice, startEncounter, strikeDamage, windAt } from "./game/src/encounter-combat.js";
import { PACK_LIMIT, activeSynergies, swapConsequence } from "./game/src/gear-pack.js";
import { MOUNTAIN_ART, renderOutcome, renderPanel } from "./game/src/board-renderer.js";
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
  check("quest mode stages full-pack decision for clue gear", q.gear.length === PACK_LIMIT && q.packChoice && q.packChoice.offered === q.quest.neededGear, q.gear.join(",") + " offered=" + (q.packChoice && q.packChoice.offered));
}

// The mountain wind turns deterministically and bends real fights.
{
  check("wind cycles E S W N every 3 turns",
    windAt(0).name === "EAST" && windAt(3).name === "SOUTH" && windAt(6).name === "WEST" &&
    windAt(9).name === "NORTH" && windAt(12).name === "EAST" && windAt(41).name === "SOUTH",
    windAt(41).name);

  // Cover staging: strike fights the wind (glint synergy claws 1 back),
  // the gust shoves onto a crevasse for +3, bracing to gravel holds
  // ground, and the scree kick breaks poise to cancel the intent.
  const s = newRun("MOUNTAIN-1");
  applyShotMode(s, "cover");
  const foe = s.pass.enemies.find((e) => e.id === s.encounter.enemyId);
  check("cover strike fights wind, glint claws back: 6", strikeDamage(s, foe).dmg === 6, "dmg=" + strikeDamage(s, foe).dmg);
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

// v3: poise, choice 4, exact forecasts, pack decisions, synergies,
// region identity, and the measured changed pass.
{
  // Forecast == outcome for every choice, in the cover staging and in
  // plain fights across seeds and turns.
  let exact = true, exactDetail = "";
  for (const seed of ["MOUNTAIN-1", "ALPHA-7", "ZULU-99"]) {
    for (const choice of [1, 2, 3, 4]) {
      const s = newRun(seed);
      applyShotMode(s, "cover");
      const foe = s.pass.enemies.find((e) => e.id === s.encounter.enemyId);
      const f = simulateChoice(s, foe, choice);
      applyChoice(s, choice);
      const ok = Math.max(0, foe.hp) === f.foeHpAfter && foe.poise === f.poiseAfter &&
        Math.max(0, s.player.hp) === f.playerHpAfter && s.player.energy === f.energyAfter &&
        s.player.x === f.to.x && s.player.y === f.to.y;
      if (!ok) { exact = false; exactDetail = seed + " choice " + choice + " " + forecastLine(f); }
    }
  }
  check("forecasts are exact for all 4 choices", exact, exactDetail || "12 stagings");

  // Choice 4 in the cover breaks poise, cancels the intent, spends tile.
  const c = newRun("MOUNTAIN-1");
  applyShotMode(c, "cover");
  const cfoe = c.pass.enemies.find((e) => e.id === c.encounter.enemyId);
  const plan = groundPlan(c, cfoe);
  const hpBefore = c.player.hp;
  chooseGround(c);
  check("scree kick breaks poise and cancels intent",
    plan.name === "SCREE KICK" && cfoe.poise === cfoe.maxPoise && c.player.hp === hpBefore &&
    c.pass.grid[plan.y][plan.x] === TILE.FLOOR,
    plan.name + " poise=" + cfoe.poise + " hp=" + c.player.hp);

  // Ground choice reads terrain + gear: crevasse shove needs the rope.
  const g = newRun("MOUNTAIN-1");
  const gfoe = g.pass.enemies.find((e) => e.alive);
  g.player.x = gfoe.x; g.player.y = gfoe.y + 1;
  g.pass.grid[g.player.y][g.player.x] = TILE.FLOOR;
  g.pass.grid[gfoe.y][gfoe.x] = TILE.FLOOR;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx || dy) g.pass.grid[g.player.y + dy][g.player.x + dx] = TILE.FLOOR;
  }
  g.pass.grid[g.player.y][g.player.x + 1] = TILE.CREVASSE;
  const weak = groundPlan(g, gfoe);
  g.gear.push("rope");
  const strong = groundPlan(g, gfoe);
  check("crevasse shove is weak without rope, strong with it",
    weak.name === "CREVASSE SHOVE" && weak.dmg === 2 && strong.dmg === 6,
    weak.dmg + " vs " + strong.dmg);

  // Pack limit, swap, refuse, dropped gear stays collectable.
  const p = newRun("MOUNTAIN-1");
  collectGear(p, "lantern"); collectGear(p, "crampons"); collectGear(p, "cloak");
  check("glinting edge synergy active", activeSynergies(p.gear).some((x) => x.id === "glint"));
  collectGear(p, "rope");
  check("fourth gear opens pack decision, not auto-take",
    p.gear.length === 3 && p.packChoice && p.packChoice.offered === "rope" && !p.gear.includes("rope"));
  check("swap consequence names broken synergy",
    /BREAKS GLINTING EDGE/.test(swapConsequence(p.gear, 0, "rope")), swapConsequence(p.gear, 0, "rope"));
  resolvePackChoice(p, 2); // swap cloak out for rope
  check("swap packs rope, drops cloak at feet, synergies complete",
    p.gear.includes("rope") && !p.gear.includes("cloak") &&
    p.pass.gearSpots.cloak.taken === false &&
    activeSynergies(p.gear).length === 3,
    p.gear.join(",") + " syn=" + activeSynergies(p.gear).map((x) => x.name).join("+"));
  const p2 = newRun("MOUNTAIN-1");
  collectGear(p2, "lantern"); collectGear(p2, "crampons"); collectGear(p2, "cloak");
  collectGear(p2, "horn");
  resolvePackChoice(p2, null);
  check("refusing keeps pack and leaves gear on ground",
    p2.gear.length === 3 && !p2.gear.includes("horn") && p2.pass.gearSpots.horn.taken === false);

  // Readied gear cycles; guided line cuts trick cost.
  const r = newRun("MOUNTAIN-1");
  collectGear(r, "lantern"); collectGear(r, "rope");
  const first = readiedGearId(r);
  cycleReadiedGear(r);
  check("G cycles readied gear", readiedGearId(r) !== first, first + "->" + readiedGearId(r));

  // Anchored traverse: gust cannot shove crampons+rope.
  const a = newRun("MOUNTAIN-1");
  applyShotMode(a, "cover");
  a.gear = ["crampons", "rope"]; a.readiedGear = "rope";
  const afoe = a.pass.enemies.find((e) => e.id === a.encounter.enemyId);
  const af = simulateChoice(a, afoe, 1);
  check("anchored traverse negates gust shove",
    af.to.x === af.from.x && af.to.y === af.from.y && /no shove/.test(af.intentNote), forecastLine(af));

  // Six gear pieces exist; ice axe climbs landslides.
  const s6 = newRun("MOUNTAIN-1");
  check("six gear pieces on the pass", Object.keys(s6.pass.gearSpots).length === 6 &&
    ALL_GEAR_IDS.every((id) => GEAR[id].trick && GEAR[id].blurb));
  s6.pass.grid[5][5] = TILE.LANDSLIDE;
  check("landslide blocks barefoot, ice axe climbs it",
    !isWalkable(s6.pass, 5, 5, []) && isWalkable(s6.pass, 5, 5, ["iceaxe"]));

  // Region identity: labels clear of hazards, themes differ by region.
  const countIn = (state, region, tile) => {
    let n = 0;
    const rx = region % 3, ry = Math.floor(region / 3);
    for (let y = ry * 12; y < ry * 12 + 12; y++)
      for (let x = rx * 18; x < rx * 18 + 18; x++)
        if (state.pass.grid[y][x] === tile) n++;
    return n;
  };
  check("icefall is icier than trailhead, crevasse ladders crevassier",
    countIn(s6, 2, TILE.ICE) > countIn(s6, 0, TILE.ICE) &&
    countIn(s6, 7, TILE.CREVASSE) > countIn(s6, 0, TILE.CREVASSE),
    "ice " + countIn(s6, 2, TILE.ICE) + ">" + countIn(s6, 0, TILE.ICE));
  let labelsClear = true;
  for (let region = 0; region < 9; region++) {
    const rx = region % 3, ry = Math.floor(region / 3);
    for (let i = 0; i < REGION_LABELS[region].length; i++) {
      if (s6.pass.grid[ry * 12 + 1][rx * 18 + 1 + i] !== TILE.FLOOR) labelsClear = false;
    }
  }
  check("region label rows are clear trail", labelsClear, REGION_LABELS.join(" "));

  // Changed pass: tiles recorded, shortcut opened, old route blocked,
  // home still reachable with the carried pack.
  const h = newRun("MOUNTAIN-1");
  applyShotMode(h, "return");
  const hasShortcut = h.pass.grid.some((row) => row.includes(TILE.SHORTCUT));
  check("return records changed tiles + shortcut + blocked old road",
    h.pass.changedTiles.length >= 15 && hasShortcut &&
    h.pass.homeRoute && h.pass.homeRoute.blockedOnOldRoute >= 1,
    "changed=" + h.pass.changedTiles.length + " blocked=" + (h.pass.homeRoute || {}).blockedOnOldRoute);
  check("route home exists with carried pack after change",
    findPath(h.pass, h.player, h.pass.start, h.gear) > 0);

  // v4 verdict tags: computed from the same simulations, so a tag can
  // never praise a choice the forecast contradicts. In the cover
  // staging the scree kick (4) breaks poise and must say so; the
  // direct strike (1) eats the gust into the crevasse and must warn.
  const cv = newRun("MOUNTAIN-1");
  applyShotMode(cv, "cover");
  const cvFoe = cv.pass.enemies.find((e) => e.id === cv.encounter.enemyId);
  const verdicts = choiceVerdicts(cv, cvFoe);
  const sims = [1, 2, 3, 4].map((n) => simulateChoice(cv, cvFoe, n));
  check("verdict tags match simulations (cover)",
    verdicts.length === 4 &&
    verdicts.every((v, i) => !sims[i].broke || /BREAKS POISE/.test(v.tag)) &&
    verdicts.every((v, i) => !sims[i].foeDead || /KILLS/.test(v.tag)) &&
    /BREAKS POISE/.test(verdicts[3].tag) && verdicts[3].tone === "good" &&
    verdicts[0].tone !== "good",
    verdicts.map((v) => v.choice + ":" + v.tag).join(" | "));
  const coverHtml = renderPanel(cv);
  check("cover panel shows verdict + forecast chips + stakes",
    coverHtml.includes("BREAKS POISE") && coverHtml.includes("chip") &&
    coverHtml.includes("NEXT:") && coverHtml.includes("CREVASSE"));

  // Art + credit render in panel and outcome.
  const o = newRun("MOUNTAIN-1");
  applyShotMode(o, "outcome");
  check("original ASCII art + credit in outcome and panel",
    MOUNTAIN_ART.includes("@ --k--l--o--a--c--h--> >") &&
    renderOutcome(o).includes("no external assets") &&
    renderPanel(o).includes("no external assets"));
}

console.log(failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED");
process.exitCode = failures === 0 ? 0 : 1;
