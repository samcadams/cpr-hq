import { MODULE_ID, TEMPLATE_ROOT } from "./constants.mjs";
import HQDataModel from "./data/hq-model.mjs";
import HQJournalSheet from "./apps/hq-sheet.mjs";
import { registerSection, unregisterSection, getSections } from "./apps/sections.mjs";
import { registerCoreSections } from "./apps/core-sections.mjs";
import { isHQ, getHQ, updateHQ, createHQ, convertToHQ } from "./hq.mjs";
import { SC_DATE_HOOK } from "./calendar.mjs";
import { pruneDeletedActor, pruneDeletedItem } from "./crew.mjs";
import { registerEffectHooks, syncHQ } from "./effects.mjs";
import { registerAlert, unregisterAlert, registerCoreAlerts } from "./alerts.mjs";
import { billDialog } from "./apps/dialogs.mjs";
import { registerSocket } from "./socket.mjs";
import { registerLifestyleHQ } from "./lifestyle.mjs";
import { registerDowntimeHQ, refreshHQSheets } from "./downtime-hq.mjs";
import { registerWorkshopHooks } from "./workshop.mjs";
import { registerBillingHooks } from "./billing.mjs";
import { createCrewNote, crewHQsOf, crewNotesPages, openCrewJournal, registerCrewNotesHooks } from "./crew-notes.mjs";
import { registerUpkeepSettings, registerUpkeepHooks } from "./upkeep.mjs";
import { healingOf } from "./benefits.mjs";
import { registerTrainingHooks } from "./training.mjs";
import { registerContentSettings, contentReady } from "./content.mjs";
import { registerTableSettings, settingsAPI } from "./settings.mjs";

// socketlib announces itself during its own init, before ours runs: listen at load time.
registerSocket();

// Lifestyle & Housing lives in Sam's CPR PC Lifestyle Mechanics: redraw our views of it when it changes (presets,
// the switch, the Agent's plans).
Hooks.on("cpr-sam-pclife.lifestyleChanged", foundry.utils.debounce(() => refreshHQSheets(), 150));
Hooks.once("setup", registerLifestyleHQ);
Hooks.once("setup", registerDowntimeHQ);
registerBillingHooks();
registerCrewNotesHooks();
registerUpkeepHooks();
registerTrainingHooks();

function registerSettings() {
  registerUpkeepSettings();
  registerContentSettings();
  registerTableSettings();
}

// The GM's book texts, merged before HQ sheets render.
Hooks.once("ready", contentReady);

Hooks.once("init", () => {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntry, MODULE_ID, HQJournalSheet, {
    label: "CPRHQ.SheetLabel",
    makeDefault: false
  });

  registerSettings();
  registerCoreSections();
  registerWorkshopHooks();
  registerEffectHooks();
  registerCoreAlerts({ billDialog });
  foundry.applications.handlebars.loadTemplates({
    "cpr-hq.pips": `${TEMPLATE_ROOT}/partials/pips.hbs`,
    "cpr-hq.imp-card": `${TEMPLATE_ROOT}/partials/imp-card.hbs`,
    "cpr-hq.imp-detail": `${TEMPLATE_ROOT}/partials/imp-detail.hbs`,
    "cpr-hq.benefit-strip": `${TEMPLATE_ROOT}/partials/benefit-strip.hbs`,
    "cpr-hq.ws-hq-card": `${TEMPLATE_ROOT}/workshop/hq-card.hbs`
  });

  const api = {
    HQDataModel, HQJournalSheet,
    isHQ, getHQ, updateHQ, createHQ, convertToHQ,
    registerSection, unregisterSection, getSections, syncHQ,
    registerAlert, unregisterAlert,
    /** HQs whose crew includes the actor and still has access (active or unclaimed). */
    crewHQsOf,
    /** An HQ's shared Crew Notes pages (owned by the crew); the GM's createCrewNote adds one. */
    crewNotesPages,
    createCrewNote,
    /** Open the HQ's sheet on its Journal tab. */
    openCrewJournal,
    /** A character's best "heal as if BODY were higher" bonus from their HQs: { label, value } or null. */
    healing: { of: healingOf },
    /** The module's settings, grouped in setup order: { groups: [{ id, label, hint, menu?, keys }] }. */
    settings: settingsAPI
  };
  game.modules.get(MODULE_ID).api = api;
  Hooks.callAll(`${MODULE_ID}.registerSections`, api);
});

/* -------------------------------------------- */
/*  Journal Directory                           */
/* -------------------------------------------- */

Hooks.on("renderJournalDirectory", (app, html) => {
  const root = html instanceof HTMLElement ? html : html[0];

  if ( game.user.isGM ) {
    const actions = root.querySelector(".header-actions");
    if ( actions && !actions.querySelector(".cpr-hq-create") ) {
      const button = document.createElement("button");
      button.type = "button";
      button.classList.add("cpr-hq-create");
      button.innerHTML = `<i class="fa-solid fa-building"></i> ${game.i18n.localize("CPRHQ.CreateHQ")}`;
      button.addEventListener("click", () => createHQ());
      actions.append(button);
    }
  }

  for ( const li of root.querySelectorAll("li.directory-item[data-entry-id]") ) {
    if ( !isHQ(game.journal.get(li.dataset.entryId)) ) continue;
    li.classList.add("cpr-hq-entry");
    const name = li.querySelector(".document-name, .entry-name");
    if ( name && !name.querySelector(".cpr-hq-icon") ) {
      name.insertAdjacentHTML("afterbegin", `<i class="cpr-hq-icon fa-solid fa-building"></i>`);
    }
  }
});

Hooks.on("getJournalEntryContextOptions", (app, options) => {
  const entryFor = li => game.journal.get(li.dataset.entryId);
  options.push({
    name: "CPRHQ.ConvertToHQ",
    icon: `<i class="fa-solid fa-building"></i>`,
    condition: li => game.user.isGM && !isHQ(entryFor(li)),
    callback: li => convertToHQ(entryFor(li))
  });
});

/* -------------------------------------------- */
/*  Simple Calendar                             */
/* -------------------------------------------- */

/** Keep the date (and date-driven alerts) on open HQ sheets current, without re-rendering every clock tick. */
const refreshDates = foundry.utils.debounce(() => {
  for ( const app of foundry.applications.instances.values() ) {
    if ( (app instanceof HQJournalSheet) && app.rendered ) app.render({ parts: ["topbar", "center"] });
  }
}, 1000);

// Downtime tracks time world-wide from the last settled date (pclife's); the calendar only needs redraws.
Hooks.on(SC_DATE_HOOK, () => refreshDates());

/* -------------------------------------------- */
/*  Linked actors (crew, stash)                 */
/* -------------------------------------------- */

/** Re-render the left column of open HQ sheets that show this actor as crew or stash. */
function refreshForActor(actor) {
  if ( !actor ) return;
  for ( const app of foundry.applications.instances.values() ) {
    if ( !(app instanceof HQJournalSheet) || !app.rendered ) continue;
    const hq = app.hq;
    const linked = (hq.housing.stash === actor.uuid) || hq.crew.some(m => m.uuid === actor.uuid)
      || hq.facilities.lockup.prisoners.some(p => p.uuid === actor.uuid);
    if ( linked ) {
      // Crew panel and the Downtime/Lifestyle tab both show character data.
      app.render({ parts: ["left", "center"] });
    }
  }
}

/** Batch bursts of actor/item updates (e.g. a stash transfer) into one re-render per actor. */
const pending = new Set();
const flushRefresh = foundry.utils.debounce(() => {
  pending.forEach(refreshForActor);
  pending.clear();
}, 100);
function queueRefresh(actor) {
  if ( !actor ) return;
  pending.add(actor);
  flushRefresh();
}

Hooks.on("updateActor", actor => queueRefresh(actor));
Hooks.on("deleteActor", actor => pruneDeletedActor(actor));
Hooks.on("deleteItem", item => {
  if ( !item.parent ) pruneDeletedItem(item);
});
for ( const hook of ["createItem", "updateItem", "deleteItem"] ) {
  Hooks.on(hook, item => {
    if ( item.parent instanceof Actor ) queueRefresh(item.parent);
  });
}
