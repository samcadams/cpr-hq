import { MODULE_ID } from "./constants.mjs";

/**
 * Gear upkeep (Breaking Your Stuff) moved to Sam's CPR PC Lifestyle Mechanics (cpr-sam-pclife 0.2.0, T301), with
 * Downtime and its Gear Maintenance activity (0.5.0); use its api.upkeep. What is left here: a one-time GM notice
 * when items carry cpr-hq's old upkeep data and pclife is off.
 *
 * The old data (flags.cpr-hq.upkeep, the cpr-hq.upkeep* world settings) stays as pclife's rollback copy.
 */

const PCLIFE = "cpr-sam-pclife";
const NOTICE_SETTING = "upkeepNotice";

/* -------------------------------------------- */
/*  Moved notice                                */
/* -------------------------------------------- */

/** GM, once: tell them upkeep moved when gear carries cpr-hq's upkeep data and pclife is off. */
async function noticeMoved() {
  if ( !game.users.activeGM?.isSelf || game.modules.get(PCLIFE)?.active ) return;
  if ( game.settings.get(MODULE_ID, NOTICE_SETTING) ) return;
  const items = [...game.items, ...game.actors.contents.flatMap(a => [...a.items])];
  if ( !items.some(i => i.flags?.[MODULE_ID]?.upkeep) ) return;
  ui.notifications.warn(game.i18n.localize("CPRHQ.Upkeep.moved"), { permanent: true });
  await game.settings.set(MODULE_ID, NOTICE_SETTING, true);
}

/* -------------------------------------------- */
/*  Setup                                       */
/* -------------------------------------------- */

export function registerUpkeepSettings() {
  game.settings.register(MODULE_ID, NOTICE_SETTING, {
    name: "CPRHQ.Settings.upkeepNotice.name", hint: "CPRHQ.Settings.upkeepNotice.hint",
    scope: "world", config: false, type: Boolean, default: false
  });
}

export function registerUpkeepHooks() {
  Hooks.once("ready", noticeMoved);
}
