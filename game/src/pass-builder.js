// pass-builder.js — builds the 9-region mountain pass (3x3) from a seed.
// Owns tile types, region names, gates, hazards, gear placement and enemies.

import { makeRng } from "./seeded-rng.js";

export const REGION_W = 18;
export const REGION_H = 12;
export const PASS_W = REGION_W * 3;
export const PASS_H = REGION_H * 3;

export const TILE = {
  WALL: "#",
  FLOOR: ".",
  HIGH: "^",
  GRAVEL: ":",
  ICE: "*",
  CREVASSE: "%",
  GATE: "+",
  LANDSLIDE: "X",
  EXIT: ">",
  RELIC: "R",
  CURSE: "C",
  SHORTCUT: "S",
};

// Six pieces of gear lie on the pass; the pack (gear-pack.js) holds
// three, so carrying one guard always means leaving another behind.
export const GEAR = {
  crampons: { id: "crampons", glyph: "k", name: "Iron Crampons", guards: "ice sheets (*)", trick: "Crampon Kick", blurb: "steady on ice; kick slows" },
  lantern: { id: "lantern", glyph: "l", name: "Storm Lantern", guards: "the dark region", trick: "Lantern Blind", blurb: "see in the dark; blind cancels intent" },
  rope: { id: "rope", glyph: "o", name: "Climbing Rope", guards: "crevasses (%)", trick: "Rope Trip", blurb: "cross crevasses; trip slows" },
  iceaxe: { id: "iceaxe", glyph: "a", name: "Ice Axe", guards: "landslides (X) — climb them", trick: "Axe Hook", blurb: "climb slides; pry debris harder" },
  cloak: { id: "cloak", glyph: "c", name: "Storm Cloak", guards: "wind gusts", trick: "Cloak Flare", blurb: "gusts land soft; flare halves intent" },
  horn: { id: "horn", glyph: "h", name: "Signal Horn", guards: "storm wolves (they keep distance)", trick: "Horn Blast", blurb: "wolves slow; blast shatters poise" },
};

export const ALL_GEAR_IDS = Object.keys(GEAR);

export const REGION_NAMES = [
  "Trailhead Hollow", "Pine Switchbacks", "Icefall Steps",
  "Gravel Shoulder", "The Wind Saddle", "Blackout Basin",
  "Scree Cathedral", "Crevasse Ladders", "Sunspire Shelf",
];

const ENEMY_KINDS = [
  { kind: "wolf", glyph: "w", name: "Pass Wolf", hp: 12, poise: 6 },
  { kind: "goat", glyph: "g", name: "Crag Goat", hp: 14, poise: 8 },
  { kind: "troll", glyph: "t", name: "Saddle Troll", hp: 20, poise: 12 },
];

// Short names printed on the map itself, one per region, so the clue's
// "Region 9 — Sunspire Shelf" can be found without counting corners.
export const REGION_LABELS = [
  "1·TRAILHEAD", "2·PINES", "3·ICEFALL",
  "4·GRAVEL", "5·SADDLE", "6·BLACKOUT",
  "7·SCREE", "8·CREVASSE", "9·SUNSPIRE",
];

// Each region scatters its own ground: the icefall is mostly ice, the
// gravel shoulder mostly scree, the blackout basin choked with rock.
// Counts are tiles per region interior; the renderer adds walkable
// ground-cover glyphs in the same spirit (pines, ladders, sun glints).
const REGION_THEMES = [
  { wall: 8, high: 3, gravel: 4, ice: 0, crevasse: 0 },
  { wall: 16, high: 6, gravel: 4, ice: 0, crevasse: 0 },
  { wall: 10, high: 5, gravel: 2, ice: 16, crevasse: 2 },
  { wall: 10, high: 4, gravel: 16, ice: 0, crevasse: 2 },
  { wall: 12, high: 10, gravel: 8, ice: 2, crevasse: 2 },
  { wall: 20, high: 4, gravel: 4, ice: 0, crevasse: 3 },
  { wall: 12, high: 8, gravel: 14, ice: 0, crevasse: 2 },
  { wall: 10, high: 4, gravel: 3, ice: 4, crevasse: 14 },
  { wall: 10, high: 12, gravel: 4, ice: 8, crevasse: 6 },
];

export function regionIndexAt(x, y) {
  const rx = Math.min(2, Math.floor(x / REGION_W));
  const ry = Math.min(2, Math.floor(y / REGION_H));
  return ry * 3 + rx;
}

export function regionCenter(index) {
  const rx = index % 3;
  const ry = Math.floor(index / 3);
  return { x: rx * REGION_W + Math.floor(REGION_W / 2), y: ry * REGION_H + Math.floor(REGION_H / 2) };
}

function key(x, y) { return x + "," + y; }

export function buildPass(seed) {
  const rng = makeRng("pass:" + seed);
  const grid = [];
  for (let y = 0; y < PASS_H; y++) {
    const row = [];
    for (let x = 0; x < PASS_W; x++) row.push(TILE.FLOOR);
    grid.push(row);
  }
  // Region borders are rock walls; gates punch seeded gaps through them.
  for (let i = 0; i < PASS_W; i++) {
    grid[0][i] = TILE.WALL; grid[PASS_H - 1][i] = TILE.WALL;
  }
  for (let i = 0; i < PASS_H; i++) {
    grid[i][0] = TILE.WALL; grid[i][PASS_W - 1] = TILE.WALL;
  }
  for (let ry = 0; ry < 3; ry++) {
    for (let rx = 0; rx < 3; rx++) {
      for (let x = rx * REGION_W; x < (rx + 1) * REGION_W; x++) {
        if (ry > 0) grid[ry * REGION_H][x] = TILE.WALL;
      }
      for (let y = ry * REGION_H; y < (ry + 1) * REGION_H; y++) {
        if (rx > 0) grid[y][rx * REGION_W] = TILE.WALL;
      }
    }
  }
  const gates = [];
  function openGate(x, y, between) {
    grid[y][x] = TILE.GATE;
    gates.push({ x, y, between });
  }
  // Horizontal neighbours: gates on vertical borders.
  for (let ry = 0; ry < 3; ry++) {
    for (let rx = 0; rx < 2; rx++) {
      const bx = (rx + 1) * REGION_W;
      const gy = ry * REGION_H + rng.int(3, REGION_H - 4);
      openGate(bx, gy, [ry * 3 + rx, ry * 3 + rx + 1]);
      grid[gy][bx - 1] = TILE.FLOOR; grid[gy][bx + 1] = TILE.FLOOR;
    }
  }
  // Vertical neighbours: gates on horizontal borders.
  for (let ry = 0; ry < 2; ry++) {
    for (let rx = 0; rx < 3; rx++) {
      const by = (ry + 1) * REGION_H;
      const gx = rx * REGION_W + rng.int(3, REGION_W - 4);
      openGate(gx, by, [ry * 3 + rx, (ry + 1) * 3 + rx]);
      grid[by - 1][gx] = TILE.FLOOR; grid[by + 1][gx] = TILE.FLOOR;
    }
  }
  // Scatter rock, tactical terrain and hazards inside each region.
  const darkRegion = rng.pick([4, 5, 7]);
  for (let r = 0; r < 9; r++) {
    const rx = r % 3, ry = Math.floor(r / 3);
    const x0 = rx * REGION_W + 1, y0 = ry * REGION_H + 1;
    const w = REGION_W - 2, h = REGION_H - 2;
    const theme = REGION_THEMES[r];
    const scatter = (tile, count) => {
      for (let i = 0; i < count; i++) grid[y0 + rng.int(0, h - 1)][x0 + rng.int(0, w - 1)] = tile;
    };
    scatter(TILE.WALL, theme.wall + rng.int(0, 4));
    scatter(TILE.HIGH, theme.high);
    scatter(TILE.GRAVEL, theme.gravel);
    scatter(TILE.ICE, theme.ice);
    scatter(TILE.CREVASSE, theme.crevasse);
  }
  // Keep region centres and the start clearing walkable.
  for (let r = 0; r < 9; r++) {
    const c = regionCenter(r);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) grid[c.y + dy][c.x + dx] = TILE.FLOOR;
    // The region's name label sits on its top interior row; keep that
    // stretch open trail so the printed name never hides a hazard.
    const labelY = Math.floor(r / 3) * REGION_H + 1;
    const labelX = (r % 3) * REGION_W + 1;
    for (let i = 0; i < REGION_LABELS[r].length; i++) grid[labelY][labelX + i] = TILE.FLOOR;
  }
  const start = { x: 3, y: 3 };
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) grid[start.y + dy][start.x + dx] = TILE.FLOOR;
  grid[start.y][start.x - 1] = TILE.EXIT;

  function randomFloorIn(region, taken) {
    const rx = region % 3, ry = Math.floor(region / 3);
    for (let tries = 0; tries < 300; tries++) {
      const x = rx * REGION_W + rng.int(1, REGION_W - 2);
      const y = ry * REGION_H + rng.int(1, REGION_H - 2);
      const onLabelRow = y % REGION_H === 1 && x % REGION_W >= 1 && x % REGION_W <= REGION_LABELS[region].length;
      if (grid[y][x] === TILE.FLOOR && !taken.has(key(x, y)) && !onLabelRow) return { x, y };
    }
    return regionCenter(region);
  }

  const taken = new Set([key(start.x, start.y), key(start.x - 1, start.y)]);
  // Gear: six pieces spread over the pass, three pack slots to hold them.
  const gearSpots = {};
  const gearRegions = { crampons: 1, iceaxe: 2, lantern: 3, rope: 4, horn: 5, cloak: 6 };
  for (const id of Object.keys(GEAR)) {
    const spot = randomFloorIn(gearRegions[id], taken);
    taken.add(key(spot.x, spot.y));
    gearSpots[id] = { ...spot, region: gearRegions[id], taken: false };
  }
  // Ordinary enemies: one or two per region outside the trailhead.
  const enemies = [];
  let eid = 0;
  for (let r = 1; r < 9; r++) {
    const count = rng.int(1, 2);
    for (let i = 0; i < count; i++) {
      const spot = randomFloorIn(r, taken);
      taken.add(key(spot.x, spot.y));
      const kind = ENEMY_KINDS[rng.int(0, ENEMY_KINDS.length - 1)];
      enemies.push({
        id: eid++, kind: kind.kind, glyph: kind.glyph, name: kind.name,
        x: spot.x, y: spot.y, hp: kind.hp, maxHp: kind.hp,
        poise: kind.poise, maxPoise: kind.poise,
        intentOffset: rng.int(0, 3), aggressive: false, slowed: 0, blinded: 0, alive: true,
      });
    }
  }
  return {
    seed, grid, gates, darkRegion, start, gearSpots, enemies,
    questRegion: 8, passChanged: false, changeNotes: [],
    changedTiles: [], homeRoute: null,
  };
}

export function tileAt(pass, x, y) {
  if (x < 0 || y < 0 || x >= PASS_W || y >= PASS_H) return TILE.WALL;
  return pass.grid[y][x];
}

export function isWalkable(pass, x, y, carriedGear) {
  const t = tileAt(pass, x, y);
  if (t === TILE.WALL) return false;
  if (t === TILE.LANDSLIDE && !carriedGear.includes("iceaxe")) return false;
  if (t === TILE.CREVASSE && !carriedGear.includes("rope")) return false;
  return true;
}

export function findPath(pass, from, to, carriedGear) {
  const seen = new Set([key(from.x, from.y)]);
  const queue = [{ x: from.x, y: from.y, dist: 0 }];
  while (queue.length) {
    const cur = queue.shift();
    if (cur.x === to.x && cur.y === to.y) return cur.dist;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!seen.has(key(nx, ny)) && isWalkable(pass, nx, ny, carriedGear)) {
        seen.add(key(nx, ny));
        queue.push({ x: nx, y: ny, dist: cur.dist + 1 });
      }
    }
  }
  return -1;
}

// The same walk as findPath, but it hands back the tiles themselves so the
// renderer can paint the clue route. Living enemies block the way, except
// on the goal tile itself (the Beast stands on its own objective).
export function findPathTiles(pass, from, to, carriedGear) {
  const cameFrom = new Map([[key(from.x, from.y), null]]);
  const queue = [{ x: from.x, y: from.y }];
  const blockedByFoe = (x, y) =>
    !(x === to.x && y === to.y) && pass.enemies.some((e) => e.alive && e.x === x && e.y === y);
  while (queue.length) {
    const cur = queue.shift();
    if (cur.x === to.x && cur.y === to.y) {
      const tiles = [];
      let node = cur;
      while (node) {
        tiles.push({ x: node.x, y: node.y });
        node = cameFrom.get(key(node.x, node.y));
      }
      return tiles.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!cameFrom.has(key(nx, ny)) && isWalkable(pass, nx, ny, carriedGear) && !blockedByFoe(nx, ny)) {
        cameFrom.set(key(nx, ny), cur);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return null;
}
