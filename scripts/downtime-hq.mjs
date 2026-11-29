import { MODULE_ID } from "./constants.mjs";
import { isHQ, getHQ, updateHQ } from "./hq.mjs";
import { currentTimestamp } from "./calendar.mjs";
import { CATALOGUE } from "./data/improvements.mjs";
import { practiceSlots, clearPractice } from "./training.mjs";
import { formatSpan } from "./alerts.mjs";

/**
 * Downtime lives in Sam's CPR PC Lifestyle Mechanics (T301). Here: the HQ side of it, through pclife's
 * api.downtime.registerHQ (upgrade requirements, the first settled date, Training Area slots, "Mission IP received"),
 * and what an HQ does when a round settles or the dates shift. Settled history is pclife's
 * (flags.cpr-sam-pclife.downtimeHistory); the Training Area listens to `cpr-sam-pclife.downtimeSettled` itself.
 */

const PCLIFE = "cpr-sam-pclife";

/** pclife's api.downtime (cpr-hq requires the module). */
export const downtimeApi = () => game.modules.get(PCLIFE)?.api?.downtime;

/** Does one of the character's accessible HQs (as crew) have this upgrade at this rank? */
function requirement(actor, { improvement, rank = 1 }) {
  const ok = game.journal.some(entry => {
    if ( !isHQ(entry) ) return false;
    const hq = getHQ(entry);
    return hq.hasAccess && hq.crew.some(m => m.uuid === actor.uuid) && (hq.rankOf(improvement) >= rank);
  });
  return { ok, name: game.i18n.localize(`CPRHQ.Imp.${improvement}.name`) };
}

function improvements() {
  return Object.keys(CATALOGUE).map(id => ({ id, name: game.i18n.localize(`CPRHQ.Imp.${id}.name`) }));
}

/** The earliest unapplied HQ time, so existing "not applied" days carry over into downtime; null when none. */
function settledFloor() {
  const now = currentTimestamp();
  let earliest = null;
  for ( const entry of game.journal ) {
    if ( !isHQ(entry) ) continue;
    const { pending, since } = getHQ(entry).calendar;
    if ( pending > 0 ) earliest = Math.min(earliest ?? now, Number.isFinite(since) ? since : now - pending);
  }
  return earliest;
}

/** "Mission IP received": ends every character's Training Area Practice. */
async function missionIP() {
  const n = await clearPractice();
  ui.notifications.info(game.i18n.format("CPRHQ.Training.cleared", { n }));
  return n;
}

/** GM, on settling: HQs get the time for their facilities. */
async function onSettled(round) {
  // The hours the round covered (rounds opened before PC Life's downtime weeks: whole days).
  const seconds = (Number.isFinite(round.startAt) && Number.isFinite(round.endAt)) ? round.endAt - round.startAt : round.days * 86400;
  for ( const entry of game.journal ) {
    if ( !isHQ(entry) || getHQ(entry).status === "destroyed" ) continue;
    await updateHQ(entry, { calendar: { pending: 0, since: null } }, {
      log: { type: "facility", text: game.i18n.format("CPRHQ.Downtime.logSettled", { span: formatSpan(seconds) }) }
    });
    /** Facilities that bank time (Workshop, Lockup, Studio) listen for this. */
    Hooks.callAll(`${MODULE_ID}.applyTime`, entry, seconds);
  }
}

/** GM, after Downtime's dates moved: HQs' unapplied time moves with them. */
async function onShifted(seconds) {
  for ( const entry of game.journal ) {
    if ( !isHQ(entry) ) continue;
    const { since } = getHQ(entry).calendar;
    if ( Number.isFinite(since) ) await updateHQ(entry, { calendar: { since: since + seconds } });
  }
}

/** Re-render open HQ sheets' top bar and page (date, alerts, the Downtime/Lifestyle tab). */
export function refreshHQSheets() {
  for ( const app of foundry.applications.instances.values() ) {
    if ( app.rendered && (app.constructor.name === "HQJournalSheet") ) app.render({ parts: ["topbar", "center"] });
  }
}

/** setup (pclife sets its api in its own init): register the provider and listen to Downtime. */
export function registerDowntimeHQ() {
  const api = downtimeApi();
  if ( !api ) return;
  api.registerHQ({ requirement, improvements, settledFloor, trainingSlots: practiceSlots, missionIP });
  Hooks.on(`${PCLIFE}.downtimeSettled`, round => onSettled(round));
  Hooks.on(`${PCLIFE}.downtimeShifted`, seconds => onShifted(seconds));
  Hooks.on(`${PCLIFE}.downtimeChanged`, foundry.utils.debounce(refreshHQSheets, 150));
}
