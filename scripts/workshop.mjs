import { MODULE_ID } from "./constants.mjs";
import { isHQ, getHQ } from "./hq.mjs";
import { isFullCrew } from "./benefits.mjs";
import { getDefinition, improvementView, advanceImprovement } from "./improvements.mjs";

/**
 * The Tech Workshop moved to Sam's CPR PC Lifestyle Mechanics (cpr-sam-pclife 0.3.0, T301). What is left here is
 * the HQ's part, registered through pclife's api.workshop.registerHQ:
 *
 *  - Bench slots: one per rank of the best Workshop the Tech is full crew of, on an HQ with access.
 *  - The HQ Workshop card beside the bench (rank, tiers, GM purchase/upgrade, a link to the HQ's Workshop page).
 *  - Redraws: HQ sheets follow their Techs' Workshop data, Workshops follow the HQ.
 *
 * The old data (flags.cpr-hq.workshop, the cpr-hq workDay/halfwayCheck/workshopRoles settings) stays as pclife's
 * rollback copy.
 */

const PCLIFE = "cpr-sam-pclife";
const loc = key => game.i18n.localize(key);

/** pclife's Workshop API, or null when pclife is off. */
export function workshopApi() {
  const pclife = game.modules.get(PCLIFE);
  return pclife?.active ? pclife.api?.workshop ?? null : null;
}

/**
 * The best Workshop this character can work in: crew (full crew) of an accessible HQ with one installed.
 * @returns {{entry: JournalEntry, hq: object, rank: number}|null}
 */
export function workshopAccess(actor) {
  let best = null;
  for ( const entry of game.journal ) {
    if ( !isHQ(entry) ) continue;
    const hq = getHQ(entry);
    const rank = hq.rankOf("workshop");
    if ( !rank || !hq.hasAccess ) continue;
    const member = hq.crew.find(m => m.uuid === actor.uuid);
    if ( !member || !isFullCrew(hq, member) ) continue;
    if ( !best || (rank > best.rank) ) best = { entry, hq, rank };
  }
  return best;
}

/** An HQ the character is crew of (for the Workshop card when none has a Workshop yet). */
function crewHQ(actor) {
  return game.journal.find(e => isHQ(e) && getHQ(e).crew.some(m => (m.uuid === actor.uuid) && !m.teamMember)) ?? null;
}

/** The HQ Workshop card: rank, tiers and (GM) purchase/upgrade. Nothing for a Tech who isn't crew of an HQ. */
function workshopCard(actor) {
  const access = workshopAccess(actor);
  const entry = access?.entry ?? crewHQ(actor);
  if ( !entry ) return null;
  const hq = getHQ(entry);
  const def = getDefinition(hq, "workshop");
  const view = def ? improvementView(hq, def) : null;
  return {
    partial: "cpr-hq.ws-hq-card",
    context: {
      workshop: {
        entryUuid: entry.uuid,
        hqName: entry.name,
        rank: access?.rank ?? 0,
        view,
        canAdvance: game.user.isGM && !!view?.action,
        accessNote: !hq.hasAccess ? loc("CPRHQ.Workshop.hqNoAccess") : ""
      }
    }
  };
}

/** The card's buttons: open the HQ on its Workshop page; (GM) buy or upgrade the Workshop. */
function activateCard(panel) {
  panel.querySelector(".ws-hq")?.addEventListener("click", async event => {
    const button = event.target.closest("[data-hq-ws-action]");
    if ( !button || button.disabled ) return;
    event.preventDefault();
    event.stopPropagation();
    const entry = await fromUuid(button.dataset.uuid);
    if ( !entry ) return;
    if ( button.dataset.hqWsAction === "advanceWorkshop" ) return advanceImprovement(entry, "workshop");
    await entry.sheet?.render(true);
    return entry.sheet?.changeTab?.("workshop", "page");
  });
}

/** Techs to choose from on the HQ page: the crew's characters with the Workshop that the user can see. */
export function crewTechs(hq) {
  const api = workshopApi();
  if ( !api ) return [];
  return hq.crew.map(m => fromUuidSync(m.uuid)).filter(a => a && api.available(a) && a.testUserPermission(game.user, "OBSERVER"));
}

/* -------------------------------------------- */
/*  Redraws                                     */
/* -------------------------------------------- */

/** Re-render HQ sheets with this character in the crew (their Workshop page shows the character's projects). */
function refreshHQSheets(actor) {
  for ( const app of foundry.applications.instances.values() ) {
    if ( !app.rendered || (app.constructor.name !== "HQJournalSheet") ) continue;
    if ( app.hq.crew.some(m => m.uuid === actor.uuid) ) app.render({ parts: ["center"] });
  }
}

export function registerWorkshopHooks() {
  // pclife sets its api in its own init: register once every module's init has run.
  Hooks.once("setup", () => {
    workshopApi()?.registerHQ({ rank: actor => workshopAccess(actor)?.rank ?? 0, card: workshopCard, activate: activateCard });
  });
  Hooks.on("updateActor", (actor, changes) => {
    // Projects, bank, and anything the check bonus reads (TECH).
    if ( foundry.utils.hasProperty(changes, `flags.${PCLIFE}.workshop`) || foundry.utils.hasProperty(changes, "system.stats") ) refreshHQSheets(actor);
  });
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) {
    Hooks.on(hook, item => {
      const actor = item.parent;
      if ( (actor instanceof Actor) && ["skill", "role"].includes(item.type) ) refreshHQSheets(actor);
    });
  }
  // The HQ's Workshop rank (and crew) changes the bench and the card.
  Hooks.on("updateJournalEntry", entry => {
    if ( entry.flags?.[MODULE_ID] ) workshopApi()?.refresh?.();
  });
}
