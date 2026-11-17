import { test } from "node:test";
import assert from "node:assert/strict";
import { splitRent, SETTING_GROUPS, TABLE_RULES } from "../scripts/rules.mjs";

test("splitRent equal: floor share, remainder 1eb each to the first members", () => {
  assert.deepEqual(splitRent(1000, 3, "equal"), [334, 333, 333]);
  assert.deepEqual(splitRent(1001, 3, "equal"), [334, 334, 333]);
  assert.deepEqual(splitRent(900, 3, "equal"), [300, 300, 300]);
  assert.deepEqual(splitRent(2, 3, "equal"), [1, 1, 0]);
  assert.deepEqual(splitRent(1000, 3), [334, 333, 333]);
});

test("splitRent first and none", () => {
  assert.deepEqual(splitRent(1000, 3, "first"), [1000, 0, 0]);
  assert.deepEqual(splitRent(1000, 3, "none"), [0, 0, 0]);
  assert.deepEqual(splitRent(1000, 1, "equal"), [1000]);
});

test("splitRent: no members, no charges", () => {
  for ( const mode of ["equal", "first", "none"] ) assert.deepEqual(splitRent(1000, 0, mode), []);
});

test("splitRent: zero rent", () => {
  assert.deepEqual(splitRent(0, 2, "equal"), [0, 0]);
  assert.deepEqual(splitRent(0, 2, "first"), [0, 0]);
});

test("setting groups: setup order, menus and keys", () => {
  assert.deepEqual(SETTING_GROUPS.map(g => [g.id, g.menu, g.keys]), [
    ["billing", "tableRules", ["rentSplit"]],
    ["crewBenefits", "tableRules", ["crewEffects"]],
    ["content", undefined, ["contentFolder"]]
  ]);
});

test("every table rule is in a Table rules group, with a valid default", () => {
  const inForm = SETTING_GROUPS.filter(g => g.menu === "tableRules").flatMap(g => g.keys);
  for ( const [key, rule] of Object.entries(TABLE_RULES) ) {
    assert.ok(inForm.includes(key), key);
    if ( rule.choices ) assert.ok(rule.choices.includes(rule.default), key);
  }
});
