/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// testing/search.test.js
// Unit tests for the Search tab helpers: getCommandCatGroupLabel (media/utils.js),
// shared by the Favorites and Search tables, and the search logic in
// media/tabs/search.js (parseSearchTerms, searchCommandEntries, getSearchResults).
// The webview script is loaded into a vm sandbox.
// Run with: node testing/search.test.js

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// Arrays created inside the vm sandbox have another prototype, so compare plain JSON copies.
function sameItems(actual, expected) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected);
}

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
const searchSource = fs.readFileSync(path.resolve(__dirname, "..", "media", "tabs", "search.js"), "utf8");

/**
 * Loads media/utils.js into a sandbox with the given app `state`.
 * @param {object} state
 */
function load(state, uiState, document) {
  const sandbox = { state, document: Object.assign({ addEventListener() {} }, document), uiState: uiState || {}, CURRENT_WORKSPACE_CATEGORY_ID: "__current_workspace__" };
  vm.createContext(sandbox);
  vm.runInContext(
    `${utilsSource}\n${searchSource}\nthis.getCommandCatGroupLabel = getCommandCatGroupLabel;\nthis.parseSearchTerms = parseSearchTerms;\nthis.searchCommandEntries = searchCommandEntries;\nthis.getSearchResults = getSearchResults;\nthis.getSearchActiveIndex = getSearchActiveIndex;\nthis.stepSearchIndex = stepSearchIndex;\nthis.getSearchCountLabel = getSearchCountLabel;\nthis.isSearchShortcut = isSearchShortcut;\nthis.isSearchBlocked = isSearchBlocked;\nthis.ensureSearchDefaults = ensureSearchDefaults;`,
    sandbox
  );
  return sandbox;
}

function baseState() {
  return {
    data: {
      categories: [
        { id: "cat-dev", title: "DevOps", groups: [{ id: "grp-docker", title: "Docker" }] },
        { id: "cat-empty", title: "Misc", groups: [] },
      ],
      commands: [],
    },
    workspaceCommands: { commands: [{ id: "ws-1", groupId: "wsg-1" }], groups: [{ id: "wsg-1", title: "Build" }] },
  };
}

console.log("\n── getCommandCatGroupLabel ──");

const { getCommandCatGroupLabel: label } = load(baseState());

test("category and group are joined with a slash", function () {
  assert.strictEqual(label({ id: "c1", categoryId: "cat-dev", groupId: "grp-docker" }), "DevOps / Docker");
});

test("a command without a group shows only the category", function () {
  assert.strictEqual(label({ id: "c2", categoryId: "cat-dev", groupId: "" }), "DevOps");
});

test("an unknown group id is shown as typed", function () {
  assert.strictEqual(label({ id: "c3", categoryId: "cat-empty", groupId: "gone" }), "Misc / gone");
});

test("an unknown category shows the dash placeholder", function () {
  assert.strictEqual(label({ id: "c4", categoryId: "nope", groupId: "" }), "-");
});

test("a Current Workspace command uses that name and the workspace groups", function () {
  assert.strictEqual(label({ id: "ws-1", groupId: "wsg-1" }), "Current Workspace / Build");
});

console.log("\n── parseSearchTerms ──");

const { parseSearchTerms: terms } = load(baseState());

test("splits on any whitespace and lowercases", function () {
  sameItems(terms("  Docker   BUILD\tnow "), ["docker", "build", "now"]);
});

test("an empty or missing query gives no terms", function () {
  sameItems(terms(""), []);
  sameItems(terms("   "), []);
  sameItems(terms(undefined), []);
});

console.log("\n── searchCommandEntries ──");

function entry(id, title, description, template, categoryId, label) {
  return { command: { id, title, description, command: template }, categoryId: categoryId || "cat-a", label: label || "-" };
}

const { searchCommandEntries: search } = load(baseState());
const entries = [
  entry("1", "Build image", "Compile the app", "docker build .", "cat-a", "DevOps / Docker"),
  entry("2", "Docker prune", "Remove unused data", "docker system prune", "cat-a", "DevOps / Docker"),
  entry("3", "List files", "Show the folder", "ls -la", "cat-b", "Shell / Files"),
  entry("4", "Start", "", "npm start", "__current_workspace__", "Current Workspace"),
  entry("5", "Backup", "", "tar czf out.tgz .", "cat-b", "Docker backups / Files"),
];
const ids = (list) => list.map((item) => item.command.id);

test("an empty query returns no results", function () {
  sameItems(search(entries, "", "all"), []);
  sameItems(search(entries, "   ", "all"), []);
});

test("matching ignores letter case", function () {
  sameItems(ids(search(entries, "NPM", "all")), ["4"]);
});

test("every word must match, in any field", function () {
  sameItems(ids(search(entries, "docker compile", "all")), ["1"]);
  sameItems(ids(search(entries, "docker nothing", "all")), []);
});

test("Title, Description, Template and Cat/Group are all searched", function () {
  sameItems(ids(search(entries, "folder", "all")), ["3"]);
  sameItems(ids(search(entries, "ls", "all")), ["3"]);
  sameItems(ids(search(entries, "workspace", "all")), ["4"]);
});

test("Title matches come first, then Description/Template, then Cat/Group", function () {
  // "docker": 2 by Title, 1 by Template, 5 only through its Cat/Group label.
  sameItems(ids(search(entries, "docker", "all")), ["2", "1", "5"]);
});

test("the original order is kept inside a rank", function () {
  sameItems(ids(search(entries, "files", "all")), ["3", "5"]);
});

test("the category filter limits the results, All does not", function () {
  sameItems(ids(search(entries, "docker", "cat-b")), ["5"]);
  sameItems(ids(search(entries, "docker", "all")), ["2", "1", "5"]);
});

test("the Current Workspace category filters its own commands", function () {
  sameItems(ids(search(entries, "start", "__current_workspace__")), ["4"]);
  sameItems(ids(search(entries, "start", "cat-a")), []);
});

test("commands with missing fields do not break the search", function () {
  const sparse = [{ command: { id: "x" }, categoryId: "", label: "" }];
  sameItems(search(sparse, "x", "all"), []);
});

console.log("\n── getSearchResults ──");

test("reads the query and category from uiState and covers workspace commands", function () {
  const state = baseState();
  state.data.commands = [{ id: "g1", title: "Docker up", description: "", command: "docker compose up", categoryId: "cat-dev", groupId: "grp-docker" }];
  state.workspaceCommands.commands = [{ id: "ws-1", title: "Docker local", description: "", command: "docker ps", groupId: "wsg-1" }];
  const uiState = { searchQuery: "docker", searchCategoryId: "all" };
  const box = load(state, uiState);
  sameItems(
    box.getSearchResults().map((r) => r.command.id),
    ["g1", "ws-1"]
  );
  assert.strictEqual(box.getSearchResults()[0].label, "DevOps / Docker");

  uiState.searchCategoryId = "__current_workspace__";
  sameItems(
    box.getSearchResults().map((r) => r.command.id),
    ["ws-1"]
  );
});

console.log("\n── getSearchActiveIndex / stepSearchIndex ──");

test("the active index follows the highlighted command id", function () {
  const uiState = { searchSelectedCommandRowId: "b" };
  const box = load(baseState(), uiState);
  const results = [{ command: { id: "a" } }, { command: { id: "b" } }];
  assert.strictEqual(box.getSearchActiveIndex(results), 1);
  uiState.searchSelectedCommandRowId = "gone";
  assert.strictEqual(box.getSearchActiveIndex(results), -1);
  uiState.searchSelectedCommandRowId = null;
  assert.strictEqual(box.getSearchActiveIndex(results), -1);
});

test("stepping with nothing highlighted starts at the first or last result", function () {
  const { stepSearchIndex: step } = load(baseState());
  assert.strictEqual(step(-1, 1, 4), 0);
  assert.strictEqual(step(-1, -1, 4), 3);
});

test("stepping wraps around both ends", function () {
  const { stepSearchIndex: step } = load(baseState());
  assert.strictEqual(step(3, 1, 4), 0);
  assert.strictEqual(step(0, -1, 4), 3);
  assert.strictEqual(step(1, 1, 4), 2);
});

test("stepping with no results gives -1", function () {
  const { stepSearchIndex: step } = load(baseState());
  assert.strictEqual(step(-1, 1, 0), -1);
  assert.strictEqual(step(2, 1, 0), -1);
});

console.log("\n── getSearchCountLabel ──");

test("the counter is empty before anything is typed", function () {
  const { getSearchCountLabel: label } = load(baseState());
  assert.strictEqual(label("", 0, -1), "");
  assert.strictEqual(label("   ", 5, -1), "");
});

test("the counter shows the result count, then the position", function () {
  const { getSearchCountLabel: label } = load(baseState());
  assert.strictEqual(label("x", 0, -1), "No results");
  assert.strictEqual(label("x", 1, -1), "1 result");
  assert.strictEqual(label("x", 7, -1), "7 results");
  assert.strictEqual(label("x", 7, 2), "3 / 7");
});

console.log("\n── isSearchShortcut ──");

test("Ctrl+F is the shortcut, with or without caps lock", function () {
  const { isSearchShortcut: isShortcut } = load(baseState());
  assert.strictEqual(isShortcut({ ctrlKey: true, key: "f", code: "KeyF" }), true);
  assert.strictEqual(isShortcut({ ctrlKey: true, key: "F", code: "KeyF" }), true);
});

test("the shortcut works on a layout where the F key types another letter", function () {
  const { isSearchShortcut: isShortcut } = load(baseState());
  assert.strictEqual(isShortcut({ ctrlKey: true, key: "ب", code: "KeyF" }), true);
});

test("other combinations are not the shortcut", function () {
  const { isSearchShortcut: isShortcut } = load(baseState());
  assert.strictEqual(isShortcut({ ctrlKey: false, key: "f", code: "KeyF" }), false);
  assert.strictEqual(isShortcut({ ctrlKey: true, key: "g", code: "KeyG" }), false);
  assert.strictEqual(isShortcut({ ctrlKey: true, shiftKey: true, key: "F", code: "KeyF" }), false);
  assert.strictEqual(isShortcut({ ctrlKey: true, altKey: true, key: "f", code: "KeyF" }), false);
});

console.log("\n── isSearchBlocked ──");

test("search is allowed on a normal tab with no modal", function () {
  const box = load(baseState(), { activeTab: "commands", editingCommandId: null }, { querySelector: () => null });
  assert.strictEqual(box.isSearchBlocked(), false);
});

test("search is blocked while the Add or Edit form is open", function () {
  const noModal = { querySelector: () => null };
  assert.strictEqual(load(baseState(), { activeTab: "add", editingCommandId: null }, noModal).isSearchBlocked(), true);
  assert.strictEqual(load(baseState(), { activeTab: "commands", editingCommandId: "c1" }, noModal).isSearchBlocked(), true);
});

test("search is blocked while any modal is showing", function () {
  const withModal = { querySelector: (selector) => (selector === ".modal-overlay" ? {} : null) };
  assert.strictEqual(load(baseState(), { activeTab: "commands", editingCommandId: null }, withModal).isSearchBlocked(), true);
});

console.log("\n── ensureSearchDefaults ──");

test("a deleted category filter falls back to All", function () {
  const uiState = { searchCategoryId: "cat-gone" };
  load(baseState(), uiState).ensureSearchDefaults();
  assert.strictEqual(uiState.searchCategoryId, "all");
});

test("an existing category filter is kept", function () {
  const uiState = { searchCategoryId: "cat-dev" };
  load(baseState(), uiState).ensureSearchDefaults();
  assert.strictEqual(uiState.searchCategoryId, "cat-dev");
});

test("the Current Workspace filter is kept only while a workspace is open", function () {
  const open = baseState();
  open.workspaceFolder = "/ws";
  const keep = { searchCategoryId: "__current_workspace__" };
  load(open, keep).ensureSearchDefaults();
  assert.strictEqual(keep.searchCategoryId, "__current_workspace__");

  const drop = { searchCategoryId: "__current_workspace__" };
  load(baseState(), drop).ensureSearchDefaults();
  assert.strictEqual(drop.searchCategoryId, "all");
});

console.log("\n── renderSearchTab / renderSearchTabButton ──");

/**
 * Loads the real state, icons, utils and search scripts, so the tab's HTML is built
 * the way the webview builds it.
 */
function loadRenderer() {
  const root = path.resolve(__dirname, "..", "media");
  const sandbox = {
    acquireVsCodeApi: () => ({ postMessage() {}, getState() {}, setState() {} }),
    localStorage: { getItem: () => null, setItem() {} },
    document: { addEventListener() {}, querySelector: () => null, getElementById: () => null },
    navigator: { platform: "Win32" },
    window: {},
  };
  vm.createContext(sandbox);
  ["state.js", "icons.js", "utils.js", path.join("tabs", "search.js")].forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), sandbox, { filename: file });
  });
  vm.runInContext(
    `state.data = {
      categories: [{ id: "c1", title: "DevOps", groups: [{ id: "g1", title: "Docker" }] }],
      commands: [
        { id: "a1", title: "Docker <build>", description: "Build it", command: "docker build .", categoryId: "c1", groupId: "g1" },
        { id: "a2", title: "Other", description: "", command: "ls", categoryId: "c1", groupId: "" },
      ],
    };
    state.workspaceCommands = { commands: [], groups: [] };
    uiState.searchOpen = true;
    uiState.activeTab = "search";`,
    sandbox
  );
  // `const` declarations are not properties of the sandbox, so expose the shared object.
  sandbox.uiState = vm.runInContext("uiState", sandbox);
  return sandbox;
}

function renderWith(sandbox, query, selectedId) {
  sandbox.uiState.searchQuery = query;
  sandbox.uiState.searchSelectedCommandRowId = selectedId || null;
  return vm.runInContext("renderSearchTab()", sandbox);
}

test("before typing, the tab shows a hint and no results table", function () {
  const html = renderWith(loadRenderer(), "");
  assert.ok(html.includes("Type to search"));
  assert.ok(!html.includes("<table"));
});

test("a matching query renders one escaped result row with Cat/Group and count", function () {
  const html = renderWith(loadRenderer(), "docker");
  assert.strictEqual((html.match(/<tr data-command-id/g) || []).length, 1);
  assert.ok(html.includes('<mark class="search-hit">Docker</mark> &lt;build&gt;'));
  assert.ok(html.includes(`DevOps / <mark class="search-hit">Docker</mark>`));
  assert.ok(html.includes("1 result<"));
  assert.ok(html.includes("btn-run"));
});

test("a query with no match shows the escaped query in the empty message", function () {
  const html = renderWith(loadRenderer(), "zzz <b>");
  assert.ok(html.includes("No commands match"));
  assert.ok(html.includes("zzz &lt;b&gt;"));
  assert.ok(!html.includes("<table"));
});

test("the highlighted result is marked and the counter shows its position", function () {
  const html = renderWith(loadRenderer(), "docker", "a1");
  assert.ok(html.includes("selected-command-row"));
  assert.ok(html.includes(">1 / 1<"));
});

test("the tab button and its close button show only while Search is open", function () {
  const sandbox = loadRenderer();
  const open = vm.runInContext("renderSearchTabButton()", sandbox);
  assert.ok(open.includes('data-tab="search"'));
  assert.ok(open.includes("btn-close-search"));
  assert.ok(!open.includes("disabled"));

  sandbox.uiState.editingCommandId = "a1";
  assert.ok(vm.runInContext("renderSearchTabButton()", sandbox).includes("disabled"));

  sandbox.uiState.searchOpen = false;
  assert.strictEqual(vm.runInContext("renderSearchTabButton()", sandbox), "");
});

console.log("\n── search highlighting ──");

const hl = loadRenderer();
const mark = (text, query) => hl.markSearchHtml(text, hl.parseSearchTerms(query));
const markTemplate = (text, query) => hl.markSearchTemplateHtml(text, hl.parseSearchTerms(query));
const hit = (word) => `<mark class="search-hit">${word}</mark>`;

test("matches are marked and ignore letter case", function () {
  assert.strictEqual(mark("Docker build", "docker"), `${hit("Docker")} build`);
  assert.strictEqual(mark("Docker docker", "DOCKER"), `${hit("Docker")} ${hit("docker")}`);
});

test("every word is marked", function () {
  assert.strictEqual(mark("docker build now", "docker now"), `${hit("docker")} build ${hit("now")}`);
});

test("overlapping and touching matches become one mark", function () {
  assert.strictEqual(mark("abcd", "abc bcd"), hit("abcd"));
  assert.strictEqual(mark("abcd", "ab cd"), hit("abcd"));
});

test("text without a match, or an empty query, is only escaped", function () {
  assert.strictEqual(mark("a < b", "zzz"), "a &lt; b");
  assert.strictEqual(mark("a < b", ""), "a &lt; b");
  assert.strictEqual(mark(undefined, "a"), "");
});

test("a match can never land inside an HTML entity or tag", function () {
  // "lt", "amp", "quot" and "span" are only inside the escaped form, never in the raw text.
  assert.strictEqual(mark("a < b & c", "lt"), "a &lt; b &amp; c");
  assert.strictEqual(mark("a < b & c", "amp"), "a &lt; b &amp; c");
  assert.strictEqual(mark('say "hi"', "quot"), "say &quot;hi&quot;");
  assert.strictEqual(markTemplate("echo ${name}", "span"), 'echo <span class="var-user">${name}</span>');
});

test("a match on the characters themselves is marked and still escaped", function () {
  assert.strictEqual(mark("a < b", "<"), `a ${hit("&lt;")} b`);
  assert.strictEqual(mark("<script>", "script"), `&lt;${hit("script")}&gt;`);
});

test("regular expression characters in a word are matched literally", function () {
  assert.strictEqual(mark("a.b a-b", "a.b"), `${hit("a.b")} a-b`);
  assert.strictEqual(mark("(x)", "("), `${hit("(")}x)`);
  assert.strictEqual(mark("1+1", "+"), `1${hit("+")}1`);
});

test("with no search words the template HTML equals highlightTemplateHtml", function () {
  const samples = ["docker build -t ${name} .", 'echo "<tag>" && ls & ${a}${b} ${@unknown} ${ bad }', "", "no variables at all", "${x}"];
  samples.forEach(function (text) {
    assert.strictEqual(markTemplate(text, ""), hl.highlightTemplateHtml(text));
  });
});

test("a match inside a variable stays inside its colored span", function () {
  assert.strictEqual(markTemplate("run ${InputFile}", "input"), `run <span class="var-user">${"$"}{${hit("Input")}File}</span>`);
});

test("a match that crosses a variable edge is split into two marks", function () {
  assert.strictEqual(markTemplate("go${ab}", "o${a"), `g${hit("o")}<span class="var-user">${hit("${a")}b}</span>`);
});

test("the Search table marks the words in Title, Description, Template and Cat/Group", function () {
  const sandbox = loadRenderer();
  vm.runInContext(
    `state.data.commands[0].description = "Build the docker image";
    state.data.commands[0].command = "docker build \${name}";`,
    sandbox
  );
  const html = renderWith(sandbox, "docker");
  const marks = html.match(/<mark class="search-hit">/g) || [];
  // Title "Docker <build>", Description, Template and Cat/Group "DevOps / Docker".
  assert.strictEqual(marks.length, 4);
  assert.ok(html.includes("&lt;build&gt;"));
});

console.log("\n──────────────────────────────");
console.log(`  Total : ${passed + failed}`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);

if (failed > 0) {
  process.exit(1);
}
