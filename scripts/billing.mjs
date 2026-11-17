import { MODULE_ID } from "./constants.mjs";
import { getHQ, isHQ, updateHQ } from "./hq.mjs";
import { currentMonthLabel } from "./calendar.mjs";
import { formatNumber } from "./utils.mjs";
import { activeBenefits } from "./benefits.mjs";
import { rule, splitRent } from "./rules.mjs";

/**
 * The HQ's monthly rent bill. Nothing is automatic: the GM reviews a proposed bill and sends it. The review dialog,
 * the charging (eb deducted or BangMe! invoices) and the chat card are Sam's CPR PC Lifestyle Mechanics' billing
 * (api.billing), which also sends the Lifestyle bill since Lifestyle & Housing moved there (T301).
 * Other modules (e.g. a phone app) can listen for the `cpr-hq.billed` hook to deliver bills in-world.
 */

/** Marks our invoices; an HQ bill's also says which log row shows them (see hqInvoiceTag). */
const INVOICE_TAG = "cpr-hq-bill";

/** pclife's billing api (cpr-hq requires the module). */
export const pclifeBilling = () => game.modules.get("cpr-sam-pclife")?.api?.billing;

/** The month a new bill is for: Simple Calendar's current month, else blank for the GM to fill in. */
export function billingMonth() {
  return currentMonthLabel() ?? "";
}

/**
 * Proposed HQ bill: the effective rent split between every full crew member (Team Members aren't billed), as the
 * rentSplit table rule says (equal: any remainder goes to the first members; first; none).
 * @returns {{uuid, name, wealth, charges: {rent}}[]}
 */
export function proposeBill(hq) {
  const members = hq.crew.filter(m => !m.teamMember)
    .map(m => ({ member: m, actor: fromUuidSync(m.uuid) }))
    .filter(x => x.actor);
  const charges = splitRent(hq.effectiveRent, members.length, rule("rentSplit"));
  return members.map(({ actor }, i) => ({
    uuid: actor.uuid, name: actor.name, wealth: actor.system.wealth?.value ?? null, charges: { rent: charges[i] }
  }));
}

const sumTotals = results => results.reduce((sum, r) => sum + r.total, 0);

/** The tag of an HQ bill's invoices: where the bill's log row is, and its month. */
const hqInvoiceTag = (entry, logId, month) => [INVOICE_TAG, entry.id, logId, month].join(":");

/** The text of an HQ bill's log row: who has paid so far. */
function invoiceLogText(month, invoices) {
  const who = invoices.map(({ actorId, status }) => game.i18n.format("CPRHQ.Bill.invoiceMember", {
    name: game.actors.get(actorId)?.name ?? "?", status: game.i18n.localize(`CPRHQ.Bill.invoiceStatus.${status}`)
  }));
  return game.i18n.format("CPRHQ.Bill.logInvoice", { month, who: who.join(", ") });
}

/** An invoice from an HQ bill was answered: bring its log row up to date (active GM's client). */
async function onInvoiceSettled({ tag }) {
  const [prefix, entryId, logId, ...month] = String(tag ?? "").split(":");
  if ( (prefix !== INVOICE_TAG) || !logId ) return;
  const entry = game.journal.get(entryId);
  if ( !isHQ(entry) ) return;
  const log = getHQ(entry).toObject().log;
  const row = log.find(e => e.id === logId);
  if ( !row ) return;
  row.text = invoiceLogText(month.join(":"), game.modules.get("cpr-sam-agent").api.money.invoices({ tag }));
  await updateHQ(entry, { log });
}

/** Keep HQ bills' log rows current as their invoices are answered. */
export function registerBillingHooks() {
  Hooks.on("cpr-sam-agent.invoiceSettled", onInvoiceSettled);
}

/**
 * Reminders printed under an HQ bill: monthly benefits the players roll themselves (Morale Boost Humanity).
 * @returns {string[]}
 */
export function billNotes(hq) {
  return activeBenefits(hq).filter(b => b.type === "humanity").map(b => game.i18n.format("CPRHQ.Bill.humanityNote", {
    formula: b.formula.replace("floor(1d6/2)", "1d6/2").replace("2d6kh", "2d6 keep highest")
  }));
}

/**
 * Send an HQ's rent bill.
 * @param {JournalEntry} entry
 * @param {{month: string, mode?: "deduct"|"invoice", lines: {uuid, charges: {rent}}[]}} bill
 */
export async function sendBill(entry, { month, mode = "deduct", lines }) {
  if ( !game.user.isGM ) return;
  const hq = getHQ(entry);
  const logId = foundry.utils.randomID();
  const sent = await pclifeBilling().charge({
    title: entry.name, month, columns: ["rent"], lines, notes: billNotes(hq),
    reason: game.i18n.format("CPRHQ.Bill.reason", { hq: entry.name, month }),
    invoiceTag: mode === "invoice" ? hqInvoiceTag(entry, logId, month) : null
  });
  if ( !sent ) return;
  const invoiced = sent.results.filter(r => r.invoiced);
  const deducted = sent.results.filter(r => !r.invoiced);
  const log = [];
  if ( deducted.length ) log.push({
    type: "money",
    text: game.i18n.format("CPRHQ.Bill.logDeduct", { month, n: deducted.length }),
    delta: `${formatNumber(sumTotals(deducted))}eb`
  });
  if ( invoiced.length ) log.push({
    id: logId,
    type: "money",
    text: invoiceLogText(month, invoiced.map(r => ({ actorId: fromUuidSync(r.uuid)?.id, status: "pending" }))),
    delta: `${formatNumber(sumTotals(invoiced))}eb`
  });
  await updateHQ(entry, { billing: { lastMonth: month } }, { log });
  /**
   * A month's bill was sent. Payload is plain data so other modules (e.g. an in-world phone) can deliver it.
   * kind: "hq" (rent) or "lifestyle" (Lifestyle + Housing). mode: "deduct" or "invoice"; with invoices, each
   * line says whether it was `invoiced` (so unpaid) or deducted.
   */
  Hooks.callAll(`${MODULE_ID}.billed`, entry, { kind: "hq", month, mode, lines: sent.results, total: sent.grand, rent: hq.effectiveRent });
}

