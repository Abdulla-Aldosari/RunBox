/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// testing/toggle-variables.test.js
// Unit tests for Toggle variables: template resolution and missing-variable
// detection (media/utils.js), and the Command form type switching, validation
// and save cleanup (media/modals/command-form.js). The webview scripts are
// loaded into one vm sandbox, the way the webview loads them as script tags.
// Run with: node testing/toggle-variables.test.js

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

const MEDIA = path.resolve(__dirname, "..", "media");
const utilsSource = fs.readFileSync(path.join(MEDIA, "utils.js"), "utf8");
const formSource = fs.readFileSync(path.join(MEDIA, "modals", "command-form.js"), "utf8");

const TOGGLE_ON = "__TOGGLE_ON__";

/** Copies a sandbox value into this realm so deepStrictEqual compares structure only. */
const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const EMPTY = "__EMPTY_VALUE__";

/**
 * Loads utils.js and command-form.js into a fresh sandbox.
 * @param {{ local?: object, global?: object, remember?: object }} [vars] - stored values of command "c1"
 */
function load(vars) {
  const v = vars || {};
  const errors = [];
  const sandbox = {
    RUNBOX_EMPTY_VALUE: EMPTY,
    RUNBOX_TOGGLE_ON: TOGGLE_ON,
    document: { activeElement: null, getElementById: () => null },
    vscode: { postMessage: () => {} },
    icons: {},
    state: {
      autoVariables: [],
      commandVariables: { commands: { c1: v.local || {} } },
      globalCommandVariables: { commands: { c1: v.global || {} } },
    },
    uiState: {
      commandLocalDrafts: {},
      commandGlobalDrafts: {},
      commandSessionDrafts: {},
      commandRemember: v.remember ? { c1: v.remember } : {},
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(utilsSource, sandbox);
  // utils.js defines its own showError; replace it to record the messages
  sandbox.showError = (message) => errors.push(message);
  vm.runInContext(
    `${formSource}
this.api = { getToggleMeta, getMissingVariables, resolveCommandTemplate, highlightResolvedHtml, commandFormBuffer, validateCommandForm, finalizeCommandFormMeta };`,
    sandbox
  );
  return { api: sandbox.api, errors };
}

const toggleCommand = {
  id: "c1",
  command: "git push ${force} origin ${branch}",
  variableMeta: { force: { type: "toggle", value: "--force" } },
};

console.log("\n── Template resolution ──");

test("getToggleMeta returns the Toggle entry and null for other variables", function () {
  const { api } = load();
  assert.strictEqual(api.getToggleMeta(toggleCommand, "force").value, "--force");
  assert.strictEqual(api.getToggleMeta(toggleCommand, "branch"), null);
  assert.strictEqual(api.getToggleMeta({ id: "x", command: "" }, "force"), null);
  assert.strictEqual(api.getToggleMeta({ variableMeta: { force: { type: "toggle", value: "" } } }, "force"), null);
});

test("a Toggle switched On inserts its value", function () {
  const { api } = load({ local: { force: TOGGLE_ON, branch: "main" }, remember: { force: "local", branch: "local" } });
  assert.strictEqual(api.resolveCommandTemplate(toggleCommand), "git push --force origin main");
});

test("a Toggle switched Off is removed without leaving a double space", function () {
  const { api } = load({ local: { branch: "main" }, remember: { force: "local", branch: "local" } });
  assert.strictEqual(api.resolveCommandTemplate(toggleCommand), "git push origin main");
});

test("only the active scope decides the Toggle state", function () {
  const { api } = load({ global: { force: TOGGLE_ON, branch: "main" }, remember: { force: "local", branch: "global" } });
  assert.strictEqual(api.resolveCommandTemplate(toggleCommand), "git push origin main");
});

test("a Toggle is never reported as missing", function () {
  const { api } = load({ local: { branch: "main" }, remember: { branch: "local" } });
  assert.deepStrictEqual(Array.from(api.getMissingVariables(toggleCommand)), []);
  const second = load();
  assert.deepStrictEqual(Array.from(second.api.getMissingVariables(toggleCommand)), ["branch"]);
});

test("the highlighted preview follows the Toggle state", function () {
  const on = load({ local: { force: TOGGLE_ON, branch: "main" }, remember: { force: "local", branch: "local" } });
  assert.strictEqual(on.api.highlightResolvedHtml(toggleCommand, {}), 'git push <span class="var-user">--force</span> origin <span class="var-user">main</span>');
  const off = load({ local: { branch: "main" }, remember: { force: "local", branch: "local" } });
  assert.strictEqual(off.api.highlightResolvedHtml(toggleCommand, {}), 'git push origin <span class="var-user">main</span>');
});

console.log("\n── Command form type switching ──");

/** Opens the form buffer on a command with one Text variable "flag". */
function openForm(meta) {
  const loaded = load({ local: { flag: "--verbose" }, remember: { flag: "local" } });
  loaded.api.commandFormBuffer.capture({ id: "c1", title: "Test", command: "run ${flag}", groupId: "g", categoryId: "cat", variableMeta: meta || {} });
  return loaded;
}

test("Text to Toggle seeds the value and sets the text values aside", function () {
  const { api } = openForm();
  const buffer = api.commandFormBuffer;
  buffer.setVarType("flag", "toggle");
  assert.strictEqual(buffer.getVarType("flag"), "toggle");
  assert.deepStrictEqual(plain(buffer.getMeta().flag), { type: "toggle", value: "--verbose" });
  assert.strictEqual(buffer.local.flag, undefined);
});

test("Toggle back to Text restores the text values and keeps the Toggle value for later", function () {
  const { api } = openForm();
  const buffer = api.commandFormBuffer;
  buffer.setVarType("flag", "toggle");
  buffer.setToggleValue("flag", "-v");
  buffer.local.flag = TOGGLE_ON;
  buffer.setVarType("flag", "text");
  assert.strictEqual(buffer.local.flag, "--verbose");
  assert.strictEqual(buffer.getMeta().flag, undefined);
  buffer.setVarType("flag", "toggle");
  assert.deepStrictEqual(plain(buffer.getMeta().flag), { type: "toggle", value: "-v" });
  assert.strictEqual(buffer.local.flag, TOGGLE_ON);
});

test("Enum values survive a switch to Text and back before saving", function () {
  const enumValues = [{ title: "A", value: "a", description: "" }];
  const { api } = openForm({ flag: { type: "enum", enumValues } });
  const buffer = api.commandFormBuffer;
  buffer.setVarType("flag", "text");
  assert.strictEqual(buffer.getMeta().flag, undefined);
  assert.strictEqual(buffer.local.flag, "--verbose");
  buffer.setVarType("flag", "enum");
  assert.deepStrictEqual(plain(buffer.getMeta().flag), { type: "enum", enumValues });
  assert.strictEqual(buffer.hasChanged(), false);
});

test("an Empty Value text is not used as the Toggle value", function () {
  const loaded = load({ local: { flag: EMPTY }, remember: { flag: "local" } });
  const buffer = loaded.api.commandFormBuffer;
  buffer.capture({ id: "c1", title: "Test", command: "run ${flag}", groupId: "g", categoryId: "cat" });
  buffer.setVarType("flag", "toggle");
  assert.strictEqual(buffer.getMeta().flag.value, "");
});

test("the form switch reads and writes the state of the active scope only", function () {
  const { api } = openForm();
  const buffer = api.commandFormBuffer;
  buffer.setVarType("flag", "toggle");
  assert.strictEqual(buffer.getToggleState("flag"), false);
  buffer.setToggleState("flag", true);
  assert.strictEqual(buffer.local.flag, TOGGLE_ON);
  assert.strictEqual(buffer.global.flag, undefined);
  buffer.remember.flag = "global";
  assert.strictEqual(buffer.getToggleState("flag"), false);
  buffer.remember.flag = "local";
  assert.strictEqual(buffer.getToggleState("flag"), true);
});

test("switching the form switch Off removes the stored state", function () {
  const loaded = load({ local: { flag: TOGGLE_ON }, remember: { flag: "local" } });
  const buffer = loaded.api.commandFormBuffer;
  buffer.capture({ id: "c1", title: "Test", command: "run ${flag}", groupId: "g", categoryId: "cat", variableMeta: { flag: { type: "toggle", value: "-v" } } });
  assert.strictEqual(buffer.getToggleState("flag"), true);
  buffer.setToggleState("flag", false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(buffer.local, "flag"), false);
  buffer.setToggleState("flag", true);
  assert.strictEqual(buffer.hasChanged(), false);
});

console.log("\n── Command form validation and save ──");

test("a Toggle without a value blocks saving", function () {
  const { api, errors } = openForm();
  const buffer = api.commandFormBuffer;
  buffer.setVarType("flag", "toggle");
  buffer.setToggleValue("flag", "   ");
  assert.strictEqual(api.validateCommandForm(), "toggle:flag");
  assert.strictEqual(errors.length, 1);
  buffer.setToggleValue("flag", EMPTY);
  assert.strictEqual(api.validateCommandForm(), "toggle:flag");
  buffer.setToggleValue("flag", " -v ");
  assert.strictEqual(api.validateCommandForm(), null);
});

test("a Toggle no longer in the template does not block saving", function () {
  const { api } = openForm();
  const buffer = api.commandFormBuffer;
  buffer.setVarType("flag", "toggle");
  buffer.setToggleValue("flag", "");
  buffer.template = "run";
  assert.strictEqual(api.validateCommandForm(), null);
});

test("saving trims Toggle values and drops Enum entries without values", function () {
  const { api } = openForm({ flag: { type: "enum", enumValues: [] } });
  const buffer = api.commandFormBuffer;
  const meta = buffer.getMeta();
  meta.other = { type: "toggle", value: "  -q  " };
  buffer.setMeta(meta);
  api.finalizeCommandFormMeta();
  assert.deepStrictEqual(plain(buffer.getMeta()), { other: { type: "toggle", value: "-q" } });
});

console.log("\n──────────────────────────────");
console.log(`  Total : ${passed + failed}`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);

if (failed > 0) {
  process.exit(1);
}
