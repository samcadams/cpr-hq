import { MODULE_ID } from "./constants.mjs";
import { isHQ, getHQ } from "./hq.mjs";

/**
 * GM relay for things players may do on an HQ without owning the Journal Entry.
 * Uses socketlib; the active GM performs the change.
 */

let socket = null;

/** Can this user add pages to this HQ? Owners always; otherwise players with a character in the crew. */
export function canAddPage(entry, user = game.user) {
  if ( entry.testUserPermission(user, "OWNER") ) return true;
  if ( !isHQ(entry) ) return false;
  const hq = getHQ(entry);
  if ( hq.isFaction ) return false;
  return hq.crew.some(m => {
    const actor = fromUuidSync(m.uuid);
    return actor && !m.teamMember && actor.testUserPermission(user, "OWNER");
  });
}

/** Active GM: create a page owned by the requesting player. Returns the new page id. */
async function createPageAsGM(entryUuid, { name, type }, userId) {
  const entry = await fromUuid(entryUuid);
  const user = game.users.get(userId);
  if ( !entry || !user || !canAddPage(entry, user) ) return null;
  if ( !["text", "image", "video", "pdf"].includes(type) ) type = "text";
  const [page] = await entry.createEmbeddedDocuments("JournalEntryPage", [{
    name: name?.trim() || game.i18n.localize("CPRHQ.Pages.untitled"),
    type,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.INHERIT, [userId]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
  }]);
  return page?.id ?? null;
}

/** Ask the GM to create a page for this player. Resolves to the page, or null. */
export async function requestPage(entry, data) {
  if ( !socket ) return null;
  if ( !game.users.activeGM ) {
    ui.notifications.warn("CPRHQ.Pages.noGM", { localize: true });
    return null;
  }
  const id = await socket.executeAsGM("createPage", entry.uuid, data, game.user.id);
  if ( !id ) return null;
  // The page's own create broadcast can land just after the socket reply.
  for ( let i = 0; (i < 20) && !entry.pages.has(id); i++ ) await new Promise(r => setTimeout(r, 100));
  return entry.pages.get(id) ?? null;
}

export function registerSocket() {
  Hooks.once("socketlib.ready", () => {
    socket = socketlib.registerModule(MODULE_ID);
    socket.register("createPage", createPageAsGM);
  });
}
