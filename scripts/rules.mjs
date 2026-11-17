/**
 * Table rules: the GM's world toggles (settings.mjs registers them) and the pure helpers that read them.
 * No Foundry globals at import time, so node tests can import it.
 */
import { MODULE_ID } from "./constants.mjs";

export const RENT_SPLITS = ["equal", "first", "none"];
export const CREW_EFFECTS = ["auto", "manual", "display"];

/** The Table rules settings: key -> { type, default, choices?, range? }. Choice labels: CPRHQ.Settings.<key>.<choice>. */
export const TABLE_RULES = {
  rentSplit: { type: String, default: "equal", choices: RENT_SPLITS },
  crewEffects: { type: String, default: "auto", choices: CREW_EFFECTS }
};

/**
 * The module's settings in setup order (api.settings and the Table rules form both read these).
 * Labels and hints: CPRHQ.Settings.group.<id>.label / .hint. `menu`: the registerMenu key that edits them.
 */
export const SETTING_GROUPS = [
  { id: "billing", menu: "tableRules", keys: ["rentSplit"] },
  { id: "crewBenefits", menu: "tableRules", keys: ["crewEffects"] },
  { id: "content", keys: ["contentFolder"] }
];

/** A table rule's current value (any module setting, by key). */
export function rule(key) {
  return game.settings.get(MODULE_ID, key);
}

/**
 * A month's rent as `count` charges. equal: floor share, the remainder 1eb each to the first members;
 * first: all of it to the first member; none: nothing.
 */
export function splitRent(rent, count, mode = "equal") {
  if ( !(count > 0) ) return [];
  if ( mode === "none" ) return Array(count).fill(0);
  if ( mode === "first" ) return Array.from({ length: count }, (_, i) => (i ? 0 : rent));
  const share = Math.floor(rent / count);
  const remainder = rent - (share * count);
  return Array.from({ length: count }, (_, i) => share + (i < remainder ? 1 : 0));
}
