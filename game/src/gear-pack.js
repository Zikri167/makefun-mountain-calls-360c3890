// gear-pack.js — the 3-slot pack and the synergies between carried gear.
// Six pieces of gear lie on the pass but the pack holds three, so every
// pickup past the third is a real decision: swap something out (and lose
// its hazard guard and any synergy it completes) or walk away. Synergies
// here are not flavour text — encounter-combat.js reads them when it
// prices a strike, a gust, a brace and a gear trick.

import { GEAR } from "./pass-builder.js";

export const PACK_LIMIT = 3;

export const SYNERGIES = [
  {
    id: "anchored", pair: ["crampons", "rope"], name: "ANCHORED TRAVERSE",
    effect: "gusts cannot shove you",
  },
  {
    id: "glint", pair: ["lantern", "crampons"], name: "GLINTING EDGE",
    effect: "+1 strike dmg/poise",
  },
  {
    id: "guided", pair: ["lantern", "rope"], name: "GUIDED LINE",
    effect: "tricks cost 2, Brace +2 energy",
  },
  {
    id: "stormclimber", pair: ["iceaxe", "cloak"], name: "STORM CLIMBER",
    effect: "Brace jab 4 dmg, soft landings",
  },
  {
    id: "echoing", pair: ["iceaxe", "horn"], name: "ECHOING PRY",
    effect: "Horn +3 poise, ground +2 poise",
  },
];

export function activeSynergies(gear) {
  return SYNERGIES.filter((s) => s.pair.every((id) => gear.includes(id)));
}

export function hasSynergy(gear, id) {
  return activeSynergies(gear).some((s) => s.id === id);
}

export function synergyLine(gear) {
  const active = activeSynergies(gear);
  if (!active.length) return "no synergy yet — pair gear to unlock one";
  return active.map((s) => s.name + " (" + s.effect + ")").join(" · ");
}

// What swapping `slot` out for `offered` would change, in one honest line:
// the guard you lose, the guard you gain, and any synergy that breaks or
// completes. The pack-choice panel prints this beside each slot key.
export function swapConsequence(gear, slot, offered) {
  const dropped = gear[slot];
  const after = gear.slice();
  after[slot] = offered;
  const beforeNames = activeSynergies(gear).map((s) => s.name);
  const afterNames = activeSynergies(after).map((s) => s.name);
  const broken = beforeNames.filter((n) => !afterNames.includes(n));
  const gained = afterNames.filter((n) => !beforeNames.includes(n));
  let text = "lose " + GEAR[dropped].guards + "; gain " + GEAR[offered].guards;
  if (broken.length) text += "; BREAKS " + broken.join(", ");
  if (gained.length) text += "; completes " + gained.join(", ");
  return text;
}
