/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// testing/custom-select.test.js
// Unit tests for computeFixedMenuPosition (media/utils.js): where a dropdown menu drawn with
// position: fixed is placed, used for the menus inside the scrolling variable input dialog.
// Run with: node testing/custom-select.test.js

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let passed = 0;
let failed = 0;

function test(description, fn) {
  try {
    fn();
    console.log(`  ✓  ${description}`);
    passed++;
  } catch (err) {
    console.error(`  ✗  ${description}`);
    console.error(`       ${err.message}`);
    failed++;
  }
}

const utilsSource = fs.readFileSync(path.resolve(__dirname, "..", "media", "utils.js"), "utf8");
const sandbox = { document: { addEventListener() {} }, state: {}, uiState: {} };
vm.createContext(sandbox);
vm.runInContext(`${utilsSource}\nthis.computeFixedMenuPosition = computeFixedMenuPosition;`, sandbox);
const place = (rect, menuHeight, vw, vh) => JSON.parse(JSON.stringify(sandbox.computeFixedMenuPosition(rect, menuHeight, vw, vh)));

const rect = (top, height, left, width) => ({ top, bottom: top + height, left, width });

test("opens below the button when there is room", () => {
  const p = place(rect(200, 27, 100, 300), 150, 1000, 700);
  assert.deepStrictEqual(p, { top: 231, left: 100, width: 300, openUp: false });
});

test("opens above when below is too small and above has more room", () => {
  const p = place(rect(600, 27, 100, 300), 150, 1000, 700);
  assert.strictEqual(p.openUp, true);
  assert.strictEqual(p.top, 600 - 4 - 150);
});

test("stays below when neither side fits but below is larger", () => {
  const p = place(rect(100, 27, 100, 300), 900, 1000, 700);
  assert.strictEqual(p.openUp, false);
  assert.strictEqual(p.top, 131);
});

test("never goes above the top of the window", () => {
  const p = place(rect(80, 27, 100, 300), 400, 1000, 200);
  assert.ok(p.top >= 0);
});

test("a narrow button gets the minimum menu width", () => {
  assert.strictEqual(place(rect(200, 27, 100, 90), 100, 1000, 700).width, 160);
});

test("the menu is kept inside the window on the right", () => {
  const p = place(rect(200, 27, 900, 300), 100, 1000, 700);
  assert.strictEqual(p.left, 700);
});

test("the menu is kept inside the window on the left", () => {
  assert.strictEqual(place(rect(200, 27, -50, 300), 100, 1000, 700).left, 0);
});

console.log("\n──────────────────────────────");
console.log(`  Total : ${passed + failed}`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);

if (failed > 0) {
  process.exit(1);
}
