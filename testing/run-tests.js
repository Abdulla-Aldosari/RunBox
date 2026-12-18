/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// testing/run-tests.js
// Runs all test files sequentially, streams their output, then prints a
// unified summary table at the end.
// Run with: node testing/run-tests.js

"use strict";

const { spawnSync } = require("child_process");
const path = require("path");

// ---------------------------------------------------------------------------
// Test definitions
// ---------------------------------------------------------------------------

const TESTS = [
  { label: "Syntax", header: "Syntax test :", file: "testing/check-syntax.js" },
  { label: "Function", header: "Normalize test :", file: "testing/normalize.test.js" },
  { label: "FixShellPath", header: "Terminal test :", file: "testing/terminal.test.js" },
  { label: "RunShell", header: "Run Shell test :", file: "testing/run-shell.test.js" },
  { label: "VarShortcuts", header: "Variable Shortcuts test :", file: "testing/variable-shortcuts.test.js" },
  { label: "ToggleVars", header: "Toggle Variables test :", file: "testing/toggle-variables.test.js" },
  { label: "AutoVariables", header: "Auto Variables test :", file: "testing/auto-variables.test.js" },
  { label: "TableScroll", header: "Table Scroll test :", file: "testing/table-scroll.test.js" },
  { label: "Storage", header: "Storage test :", file: "testing/storage.test.js" },
  { label: "Exports", header: "Exports test :", file: "testing/exports.test.js" },
  { label: "HelpLinks", header: "Help Links test :", file: "testing/help-links.test.js" },
  { label: "AiGeneration", header: "AI Generation test :", file: "testing/ai-generation.test.js" },
  { label: "NameRules", header: "Name Rules test :", file: "testing/name-rules.test.js" },
  { label: "ActionButtons", header: "Action Buttons test :", file: "testing/action-buttons.test.js" },
  { label: "Search", header: "Search test :", file: "testing/search.test.js" },
  { label: "CustomSelect", header: "Custom Select test :", file: "testing/custom-select.test.js" },
  { label: "Inline-Styles", header: "Inline Styles test :", file: "testing/style-lint.test.js" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SEP = "─".repeat(55);

/**
 * Extracts Total/Passed/Failed from a test file's stdout.
 * Matches lines like:
 *   Total : 44
 *   Passed: 44
 *   Failed: 0
 * @param {string} output
 * @returns {{ total: number, passed: number, failed: number }}
 */
function parseResults(output) {
  const num = (label) => {
    const m = output.match(new RegExp(`${label}\\s*:\\s*(\\d+)`));
    return m ? parseInt(m[1], 10) : 0;
  };
  return {
    total: num("Total"),
    passed: num("Passed"),
    failed: num("Failed"),
  };
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

const results = [];
let anyFailed = false;

for (const { label, header, file } of TESTS) {
  console.log("\n\n\n" + SEP);
  console.log("# " + header);
  console.log(SEP);

  const result = spawnSync(process.execPath, [path.resolve(__dirname, "..", file)], {
    stdio: "inherit",
    encoding: "utf8",
  });

  const output = (result.stdout || "") + (result.stderr || "");
  const stats = parseResults(output);

  // spawnSync with stdio:"inherit" streams directly, output is empty — re-run
  // with pipe just for parsing if needed.
  if (stats.total === 0) {
    const parsed = spawnSync(process.execPath, [path.resolve(__dirname, "..", file)], {
      encoding: "utf8",
    });
    const combinedOutput = (parsed.stdout || "") + (parsed.stderr || "");
    const reparsed = parseResults(combinedOutput);
    results.push({ label, ...reparsed, exitCode: result.status });
  } else {
    results.push({ label, ...stats, exitCode: result.status });
  }

  if (result.status !== 0) anyFailed = true;
}

// ---------------------------------------------------------------------------
// Final summary table
// ---------------------------------------------------------------------------

console.log("\n" + SEP);
console.log("# Final Result :");
console.log(SEP);

const LABEL_WIDTH = Math.max(...results.map((r) => r.label.length));

for (const { label, total, passed, failed } of results) {
  const paddedLabel = label.padEnd(LABEL_WIDTH);
  console.log(`  ${paddedLabel}  ( Total: ${String(total).padStart(2, "0")} / Passed: ${String(passed).padStart(2, "0")} / Failed: ${String(failed).padStart(2, "0")} )`);
}

console.log(SEP);

if (anyFailed) {
  process.exit(1);
}
