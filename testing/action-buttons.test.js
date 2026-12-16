/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// testing/action-buttons.test.js
// Unit tests for the optional "Actions" column buttons (Favorite, Insert, Copy,
// Explain) controlled by uiState.actionButtonsVisibility, and for how
// media/state.js restores that setting from localStorage.
// The webview scripts are loaded into a vm sandbox with a minimal fake DOM.
// Run with: node testing/action-buttons.test.js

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

const mediaDir = path.resolve(__dirname, "..", "media");
const utilsSource = fs.readFileSync(path.join(mediaDir, "utils.js"), "utf8");
const stateSource = fs.readFileSync(path.join(mediaDir, "state.js"), "utf8");

/**
 * Loads media/utils.js with a stubbed `icons` and no favorites.
 * @param {object} visibility - value of uiState.actionButtonsVisibility
 */
function loadUtils(visibility) {
  const sandbox = {
    uiState: { actionButtonsVisibility: visibility, favoritesScope: "global" },
    icons: new Proxy({}, { get: (_t, name) => `<i:${String(name)}>` }),
    document: { querySelector: () => null, getElementById: () => null },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${utilsSource}\nthis.renderActionsCell = renderActionsCell;`, sandbox);
  sandbox.getFavoriteScope = () => "none";
  sandbox.isWorkspaceCommand = () => false;
  sandbox.getMissingVariables = () => [];
  return sandbox;
}

const ALL_ON = { favorite: true, insert: true, copy: true, explain: true };
const ALL_OFF = { favorite: false, insert: false, copy: false, explain: false };
const COMMAND = { id: "cmd-1", command: "echo hi" };
const MULTILINE = { id: "cmd-2", command: "echo a\necho b" };
const COMMANDS_TAB = { showDelete: true, showEdit: true, showGoto: false, favoriteStyle: "favorite" };
const FAVORITES_TAB = { showDelete: false, showEdit: false, showGoto: true, favoriteStyle: "unfavorite" };
const RECENT_TAB = { showDelete: false, showEdit: false, showGoto: true, favoriteStyle: "favorite" };

/**
 * Loads media/state.js with a fake localStorage holding `stored` (or nothing).
 * @param {string|undefined} stored
 * @returns {object} the restored actionButtonsVisibility
 */
function loadVisibility(stored) {
  const sandbox = {
    localStorage: {
      getItem: (key) => (key === "actionButtonsVisibility" ? (stored === undefined ? null : stored) : null),
      setItem: () => {},
    },
    document: { getElementById: () => null },
    acquireVsCodeApi: () => ({ postMessage: () => {}, getState: () => undefined, setState: () => {} }),
  };
  vm.createContext(sandbox);
  vm.runInContext(`${stateSource}\nthis.result = uiState.actionButtonsVisibility;`, sandbox);
  return JSON.parse(JSON.stringify(sandbox.result));
}

console.log("\n# renderActionsCell");

test("all buttons are rendered when everything is enabled (Commands tab)", () => {
  const html = loadUtils({ ...ALL_ON }).renderActionsCell(COMMAND, COMMANDS_TAB);
  for (const cls of ["btn-run", "btn-use", "btn-copy", "btn-edit", "btn-explain", "btn-delete-command", "btn-add-favorite"]) {
    assert.ok(html.includes(cls), `missing ${cls}`);
  }
});

test("hiding Favorite removes only the favorite button", () => {
  const html = loadUtils({ ...ALL_ON, favorite: false }).renderActionsCell(COMMAND, COMMANDS_TAB);
  assert.ok(!html.includes("btn-add-favorite"));
  assert.ok(html.includes("btn-use") && html.includes("btn-copy") && html.includes("btn-explain"));
});

test("hiding Insert removes the button, including the disabled multi-line form", () => {
  const sandbox = loadUtils({ ...ALL_ON, insert: false });
  assert.ok(!sandbox.renderActionsCell(COMMAND, COMMANDS_TAB).includes("btn-use"));
  assert.ok(!sandbox.renderActionsCell(MULTILINE, COMMANDS_TAB).includes("multi-line"));
  assert.ok(
    loadUtils({ ...ALL_ON })
      .renderActionsCell(MULTILINE, COMMANDS_TAB)
      .includes("multi-line")
  );
});

test("hiding Copy removes only the copy button", () => {
  const html = loadUtils({ ...ALL_ON, copy: false }).renderActionsCell(COMMAND, COMMANDS_TAB);
  assert.ok(!html.includes("btn-copy"));
  assert.ok(html.includes("btn-use") && html.includes("btn-explain") && html.includes("btn-add-favorite"));
});

test("hiding Explain removes only the explain button", () => {
  const html = loadUtils({ ...ALL_ON, explain: false }).renderActionsCell(COMMAND, COMMANDS_TAB);
  assert.ok(!html.includes("btn-explain"));
  assert.ok(html.includes("btn-use") && html.includes("btn-copy") && html.includes("btn-add-favorite"));
});

test("Run, Edit and Delete stay when every optional button is hidden", () => {
  const html = loadUtils({ ...ALL_OFF }).renderActionsCell(COMMAND, COMMANDS_TAB);
  assert.ok(html.includes("btn-run") && html.includes("btn-edit") && html.includes("btn-delete-command"));
  for (const cls of ["btn-use", "btn-copy", "btn-explain", "btn-add-favorite"]) {
    assert.ok(!html.includes(cls), `${cls} should be hidden`);
  }
});

test("the Remove-from-favorites button of the Favorites tab is never hidden", () => {
  const html = loadUtils({ ...ALL_OFF }).renderActionsCell(COMMAND, FAVORITES_TAB);
  assert.ok(html.includes("btn-unfavorite"));
  assert.ok(html.includes("btn-run") && html.includes("btn-goto-command"));
  assert.ok(!html.includes("btn-copy") && !html.includes("btn-use"));
});

test("Recent tab honours Favorite, Insert and Copy; it has no Explain button", () => {
  const on = loadUtils({ ...ALL_ON }).renderActionsCell(COMMAND, RECENT_TAB);
  assert.ok(on.includes("btn-add-favorite") && on.includes("btn-use") && on.includes("btn-copy"));
  assert.ok(!on.includes("btn-explain"));
  const off = loadUtils({ ...ALL_OFF }).renderActionsCell(COMMAND, RECENT_TAB);
  assert.ok(!off.includes("btn-add-favorite") && !off.includes("btn-use") && !off.includes("btn-copy"));
});

console.log("\n# actionButtonsVisibility (state.js)");

test("defaults to everything visible when nothing is stored", () => {
  assert.deepStrictEqual(loadVisibility(undefined), ALL_ON);
});

test("restores stored booleans", () => {
  assert.deepStrictEqual(loadVisibility(JSON.stringify({ favorite: false, insert: true, copy: false, explain: true })), {
    favorite: false,
    insert: true,
    copy: false,
    explain: true,
  });
});

test("missing or non-boolean stored values fall back to visible", () => {
  assert.deepStrictEqual(loadVisibility(JSON.stringify({ copy: false, insert: "no", explain: null })), {
    favorite: true,
    insert: true,
    copy: false,
    explain: true,
  });
});

test("corrupt stored JSON falls back to everything visible", () => {
  assert.deepStrictEqual(loadVisibility("{not json"), ALL_ON);
});

console.log("\n──────────────────────────────");
console.log(`  Total : ${passed + failed}`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);

if (failed > 0) {
  process.exit(1);
}
