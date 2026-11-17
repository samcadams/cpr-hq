/**
 * Lifestyle & Housing moved to Sam's CPR PC Lifestyle Mechanics (cpr-sam-pclife 0.4.0, T301): the cards, presets,
 * pets, Trauma Team and App Store plans, the Lifestyle bill and the "Bad sleep" effect. What is left here: the
 * characters the HQ sheet's Downtime section shows, and the HQ side (where a tenant lives, the Morale Boost
 * discount), registered with pclife on setup.
 *
 * The old data (flags.cpr-hq.housing / pets / badSleep, the cpr-hq.lifestylePresets and billAgentPlans world
 * settings) stays as pclife's rollback copy.
 */
import { isHQ, getHQ } from "./hq.mjs";
import { lifestyleModifier, isFullCrew } from "./benefits.mjs";

/** pclife's Lifestyle api, or null while the module is off. */
function lifestyleApi() {
  const pclife = game.modules.get("cpr-sam-pclife");
  return pclife?.active ? pclife.api?.lifestyle ?? null : null;
}

/** The characters the Downtime/Lifestyle views show: the given ones, else every player character (GM) or one's own. */
export function lifestyleActors(options) {
  return lifestyleApi()?.actors(options) ?? [];
}

/* -------------------------------------------- */
/*  The HQ side                                 */
/* -------------------------------------------- */

/** The HQ this character lives in as a tenant (active, accessible HQs only), or null: no Housing rent while they do. */
function residence(actor) {
  for ( const entry of game.journal ) {
    if ( !isHQ(entry) ) continue;
    const hq = getHQ(entry);
    if ( !hq.hasAccess || hq.isFaction ) continue;
    if ( hq.crew.some(m => (m.uuid === actor.uuid) && m.tenant) ) return entry;
  }
  return null;
}

/** Morale Boost etc.: Lifestyle discount from the HQ(s) this character is full crew of (best one applies). */
function discount(actor) {
  let best = 0;
  for ( const entry of game.journal ) {
    if ( !isHQ(entry) ) continue;
    const hq = getHQ(entry);
    const member = hq.crew.find(m => m.uuid === actor.uuid);
    if ( !member || !isFullCrew(hq, member) ) continue;
    best = Math.min(best, lifestyleModifier(hq));
  }
  return best;
}

/** setup: tell pclife's Lifestyle where tenants live and what discount HQs give. */
export function registerLifestyleHQ() {
  game.modules.get("cpr-sam-pclife")?.api?.lifestyle?.registerHQ({ residence, discount });
}
