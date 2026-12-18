/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/tabs/search.js
// "Search" tab — search logic first (pure helpers, no DOM), rendering after.
// Loads after categories.js.

// ─── Search logic ──────────────────────────────────────────────────────────────

/**
 * Splits a search query into lowercase terms. Every term must match for a
 * command to be a result, so "docker build" finds commands containing both.
 * @param {string} query
 * @returns {string[]}
 */
function parseSearchTerms(query) {
  return String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Lists every searchable command as `{ command, categoryId, label }`: the global
 * commands plus the "Current Workspace" ones (which carry the pseudo-category id).
 * `label` is the Cat/Group text, which is searchable too.
 * @returns {Array<{command: object, categoryId: string, label: string}>}
 */
function buildSearchEntries() {
  const globalEntries = (state.data.commands || []).map(function (command) {
    return { command: command, categoryId: command.categoryId || "", label: getCommandCatGroupLabel(command) };
  });
  const workspaceEntries = ((state.workspaceCommands && state.workspaceCommands.commands) || []).map(function (command) {
    return { command: command, categoryId: CURRENT_WORKSPACE_CATEGORY_ID, label: getCommandCatGroupLabel(command) };
  });
  return globalEntries.concat(workspaceEntries);
}

/**
 * Filters and orders search entries. Returns [] for an empty query.
 * Order: commands whose Title holds every term, then those matching through
 * Title + Description + Template, then those that need the Cat/Group label.
 * Inside each rank the original order is kept.
 * @param {Array<{command: object, categoryId: string, label: string}>} entries
 * @param {string} query
 * @param {string} categoryId "all" or a category id (the "Current Workspace" id included)
 * @returns {Array<{command: object, categoryId: string, label: string}>}
 */
function searchCommandEntries(entries, query, categoryId) {
  const terms = parseSearchTerms(query);
  if (!terms.length) {
    return [];
  }

  const ranked = [];
  entries.forEach(function (entry, index) {
    if (categoryId && categoryId !== "all" && entry.categoryId !== categoryId) {
      return;
    }
    const command = entry.command;
    const title = String(command.title || "").toLowerCase();
    const content = `${title}\n${String(command.description || "").toLowerCase()}\n${String(command.command || "").toLowerCase()}`;
    const full = `${content}\n${String(entry.label || "").toLowerCase()}`;

    if (!terms.every((term) => full.includes(term))) {
      return;
    }
    let rank = 2;
    if (terms.every((term) => title.includes(term))) {
      rank = 0;
    } else if (terms.every((term) => content.includes(term))) {
      rank = 1;
    }
    ranked.push({ entry: entry, rank: rank, index: index });
  });

  ranked.sort(function (a, b) {
    return a.rank - b.rank || a.index - b.index;
  });
  return ranked.map((item) => item.entry);
}

// ─── Search highlighting ───────────────────────────────────────────────────────
// Matches are found in the raw text and each piece is escaped on its own, so a
// match can never land inside an HTML entity or tag (searching "lt" or "span"
// cannot break "&lt;" or a variable's <span>).

/**
 * Character ranges of the raw `text` matched by any term, as sorted, merged
 * [start, end) pairs. Matching ignores letter case.
 * @param {string} text
 * @param {string[]} terms
 * @returns {Array<[number, number]>}
 */
function getSearchHighlightRanges(text, terms) {
  const found = [];
  terms.forEach(function (term) {
    if (!term) {
      return;
    }
    const pattern = new RegExp(escapeRegExp(term), "gi");
    let match = pattern.exec(text);
    while (match) {
      found.push([match.index, match.index + match[0].length]);
      match = pattern.exec(text);
    }
  });
  found.sort(function (a, b) {
    return a[0] - b[0] || a[1] - b[1];
  });
  const merged = [];
  found.forEach(function (range) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) {
      last[1] = Math.max(last[1], range[1]);
    } else {
      merged.push([range[0], range[1]]);
    }
  });
  return merged;
}

/**
 * Escaped HTML of text.slice(from, to) with the parts inside `ranges` wrapped in <mark>.
 * @param {string} text
 * @param {number} from
 * @param {number} to
 * @param {Array<[number, number]>} ranges
 * @returns {string}
 */
function markSearchSlice(text, from, to, ranges) {
  let html = "";
  let pos = from;
  ranges.forEach(function (range) {
    const start = Math.max(range[0], from);
    const end = Math.min(range[1], to);
    if (start >= end) {
      return;
    }
    html += escapeHtml(text.slice(pos, start));
    html += `<mark class="search-hit">${escapeHtml(text.slice(start, end))}</mark>`;
    pos = end;
  });
  return html + escapeHtml(text.slice(pos, to));
}

/**
 * Escaped HTML of `text` with every search term marked.
 * @param {string} text
 * @param {string[]} terms
 * @returns {string}
 */
function markSearchHtml(text, terms) {
  const value = String(text == null ? "" : text);
  return markSearchSlice(value, 0, value.length, getSearchHighlightRanges(value, terms));
}

/**
 * Same HTML as highlightTemplateHtml (variable tokens colored: .var-user for
 * ${name}, .var-auto for a known ${@name}), with every search term marked as well.
 * A match inside a variable stays inside its colored span; a match that crosses a
 * variable's edge is split into two marks.
 * @param {string} text raw template
 * @param {string[]} terms
 * @returns {string}
 */
function markSearchTemplateHtml(text, terms) {
  const value = String(text == null ? "" : text);
  const ranges = getSearchHighlightRanges(value, terms);
  const autoValues = getAutoVariablePreviewValues();
  const tokenPattern = /\$\{(@?)([a-zA-Z0-9_]+)\}/g;
  let html = "";
  let pos = 0;
  let match = tokenPattern.exec(value);
  while (match) {
    html += markSearchSlice(value, pos, match.index, ranges);
    const end = match.index + match[0].length;
    const tokenHtml = markSearchSlice(value, match.index, end, ranges);
    if (!match[1]) {
      html += `<span class="var-user">${tokenHtml}</span>`;
    } else if (Object.prototype.hasOwnProperty.call(autoValues, match[2])) {
      html += `<span class="var-auto">${tokenHtml}</span>`;
    } else {
      html += tokenHtml;
    }
    pos = end;
    match = tokenPattern.exec(value);
  }
  return html + markSearchSlice(value, pos, value.length, ranges);
}

/**
 * Results for the current Search tab state (query + category filter).
 * @returns {Array<{command: object, categoryId: string, label: string}>}
 */
function getSearchResults() {
  return searchCommandEntries(buildSearchEntries(), uiState.searchQuery, uiState.searchCategoryId);
}

/**
 * Position of the highlighted result inside `results`, or -1 when none is highlighted.
 * Derived from the highlighted command id, so it stays right after the list changes.
 * @param {Array<{command: object}>} results
 * @returns {number}
 */
function getSearchActiveIndex(results) {
  if (!uiState.searchSelectedCommandRowId) {
    return -1;
  }
  return results.findIndex(function (entry) {
    return entry.command.id === uiState.searchSelectedCommandRowId;
  });
}

/**
 * Next highlighted position when stepping through `total` results (wraps around).
 * With nothing highlighted yet, stepping forward starts at the first result and
 * stepping back at the last one.
 * @param {number} current index of the highlighted result, -1 when none
 * @param {number} delta 1 for next, -1 for previous
 * @param {number} total
 * @returns {number} -1 when there are no results
 */
function stepSearchIndex(current, delta, total) {
  if (total <= 0) {
    return -1;
  }
  if (current < 0) {
    return delta > 0 ? 0 : total - 1;
  }
  return (((current + delta) % total) + total) % total;
}

/**
 * Text of the result counter next to the search box.
 * @param {string} query
 * @param {number} total number of results
 * @param {number} activeIndex index of the highlighted result, -1 when none
 * @returns {string}
 */
function getSearchCountLabel(query, total, activeIndex) {
  if (!parseSearchTerms(query).length) {
    return "";
  }
  if (total === 0) {
    return "No results";
  }
  if (activeIndex >= 0) {
    return `${activeIndex + 1} / ${total}`;
  }
  return `${total} ${total === 1 ? "result" : "results"}`;
}

/**
 * True for the Search shortcut: Ctrl+F (Cmd+F on macOS). The physical key is
 * checked too, so it also works on keyboard layouts where F types another letter.
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
function isSearchShortcut(e) {
  return isModKeyPressed(e) && !e.shiftKey && !e.altKey && (e.code === "KeyF" || String(e.key).toLowerCase() === "f");
}

/**
 * True while the command form (Add or Edit) is open. The Search tab cannot be
 * opened or closed then, so the form's unsaved changes are never discarded.
 * @returns {boolean}
 */
function isSearchFormOpen() {
  return !!uiState.editingCommandId || uiState.activeTab === "add";
}

/**
 * True when Search must not open: the command form is open or a modal is showing.
 * @returns {boolean}
 */
function isSearchBlocked() {
  return isSearchFormOpen() || !!document.querySelector(".modal-overlay");
}

/**
 * Drops a stale category filter (for example after its category was deleted).
 */
function ensureSearchDefaults() {
  const id = uiState.searchCategoryId;
  if (id === "all") {
    return;
  }
  if (id === CURRENT_WORKSPACE_CATEGORY_ID && state.workspaceFolder) {
    return;
  }
  const exists = (state.data.categories || []).some(function (category) {
    return category.id === id;
  });
  if (!exists) {
    uiState.searchCategoryId = "all";
  }
}

// ─── Search Tab (rendering) ────────────────────────────────────────────────────

function renderSearchCategorySelect() {
  const options = [{ value: "all", label: "All categories" }];
  if (state.workspaceFolder) {
    options.push({ value: CURRENT_WORKSPACE_CATEGORY_ID, label: "Current Workspace", itemClass: "cs-item-current-workspace" });
  }
  (state.data.categories || []).forEach(function (category) {
    options.push({ value: category.id, label: category.title });
  });
  return renderCustomSelect("search-category-select", "search-category-btn", "search-category-menu", options, uiState.searchCategoryId, "", false, "search-category-wrap");
}

function renderSearchTable(results) {
  const terms = parseSearchTerms(uiState.searchQuery);
  return `
    <div class="table-wrap table-scroll" tabindex="0" role="region" aria-label="Search results">
      <table class="cmds-table search-table">
        <thead>
          <tr>
            <th class="search-t-title-column">Title</th>
            <th class="search-t-template-column">Template</th>
            <th class="search-t-groups-column">Cat/Group</th>
            <th class="search-t-action-column">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${results
            .map(function (entry) {
              const command = entry.command;
              const titleHtml = command.helpUrl
                ? `<a class="cmd-title-link" data-url="${escapeAttr(command.helpUrl)}" data-tooltip="Open documentation">${markSearchHtml(command.title, terms)}</a>`
                : `<strong>${markSearchHtml(command.title, terms)}</strong>`;
              const descriptionHtml = command.description ? `<div class="search-description muted">${markSearchHtml(command.description, terms)}</div>` : "";
              const selectedClass = command.id === uiState.searchSelectedCommandRowId ? ' class="selected-command-row"' : "";
              return `
              <tr data-command-id="${escapeAttr(command.id)}"${selectedClass}>
                <td class="search-t-title-column">${titleHtml}${descriptionHtml}</td>
                <td class="search-t-template-column"><pre class="template-cell">${markSearchTemplateHtml(command.command, terms)}</pre></td>
                <td class="search-t-groups-column">${markSearchHtml(entry.label, terms)}</td>
                <td class="search-t-action-column">
                  ${renderActionsCell(command, { showDelete: true, showEdit: true, showGoto: false, favoriteStyle: "favorite" })}
                </td>
              </tr>
            `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

/**
 * The Search entry in the tab bar: the tab itself plus its close (X) button.
 * Empty while the Search tab is not open. The close button is disabled while the
 * command form is open.
 * @returns {string}
 */
function renderSearchTabButton() {
  if (!uiState.searchOpen) {
    return "";
  }
  const isActive = !uiState.editingCommandId && uiState.activeTab === "search";
  return `
    <span class="tab-group${isActive ? " active" : ""}">
      <button class="tab d-focus tab-search${isActive ? " active" : ""}" data-tab="search">${icons.search} Search</button>
      <button class="tab-close d-focus" id="btn-close-search" type="button" aria-label="Close search" data-tooltip="Close search" ${isSearchFormOpen() ? "disabled" : ""}>${icons.cancel}</button>
    </span>
  `;
}

function renderSearchTab() {
  const results = getSearchResults();
  const hasQuery = parseSearchTerms(uiState.searchQuery).length > 0;
  const countLabel = getSearchCountLabel(uiState.searchQuery, results.length, getSearchActiveIndex(results));
  const emptyMessage = hasQuery ? `No commands match "${escapeHtml(uiState.searchQuery.trim())}".` : "Type to search commands by title, description, template or category.";
  const navDisabled = results.length ? "" : "disabled";

  return `
    <section class="card${results.length ? " table-card" : ""}">
      <div class="row search-toolbar">
        <div class="search-input-wrap">
          <input id="search-input" class="input search-input" type="text" placeholder="Search commands" aria-label="Search commands" value="${escapeAttr(uiState.searchQuery)}" autocomplete="off" spellcheck="false" />
        </div>
        <button class="btn small secondary icon-btn" id="btn-search-prev" type="button" aria-label="Previous result" data-tooltip="Previous result (Shift+Enter)" ${navDisabled}>${icons.chevronUp}</button>
        <button class="btn small secondary icon-btn" id="btn-search-next" type="button" aria-label="Next result" data-tooltip="Next result (Enter)" ${navDisabled}>${icons.chevronDown}</button>
        <span class="muted search-count" id="search-count" aria-live="polite">${escapeHtml(countLabel)}</span>
        ${renderSearchCategorySelect()}
      </div>
      ${results.length ? `<div class="table-panel">${renderSearchTable(results)}</div>` : `<p class="muted search-empty">${emptyMessage}</p>`}
    </section>
  `;
}

// ─── Search Tab (open, close, events) ──────────────────────────────────────────

// Pending re-render after typing: results refresh once the user pauses.
let searchRenderTimer = null;

function resetSearchState() {
  uiState.searchQuery = "";
  uiState.searchCategoryId = "all";
  uiState.searchSelectedCommandRowId = null;
}

function focusSearchInput(selectText) {
  const input = document.getElementById("search-input");
  if (input) {
    input.focus();
    if (selectText) {
      input.select();
    }
  }
}

/**
 * Remembers whether the search box has focus (and its caret) before render()
 * rebuilds the page, so restoreSearchInputFocus() can put it back.
 * @returns {{start: number, end: number} | null}
 */
function captureSearchInputFocus() {
  const el = document.activeElement;
  if (el && el.id === "search-input") {
    return { start: el.selectionStart, end: el.selectionEnd };
  }
  return null;
}

function restoreSearchInputFocus(snapshot) {
  if (!snapshot) {
    return;
  }
  const input = document.getElementById("search-input");
  if (!input) {
    return;
  }
  input.focus();
  try {
    input.setSelectionRange(snapshot.start, snapshot.end);
  } catch {}
}

/**
 * Opens the Search tab, or focuses its box when it is already the active tab.
 * Does nothing while the command form or a modal is open. A tab that is open
 * but in the background keeps its query.
 */
function openSearchTab() {
  if (isSearchBlocked()) {
    return;
  }
  if (uiState.activeTab === "search") {
    focusSearchInput(true);
    return;
  }
  if (!uiState.searchOpen) {
    resetSearchState();
  }
  uiState.searchReturnTab = uiState.activeTab;
  uiState.searchOpen = true;
  uiState.sortingMode = false;
  uiState.activeTab = "search";
  render();
  focusSearchInput(true);
}

/**
 * Closes the Search tab. When it was the active tab, goes back to the tab it
 * was opened from. Does nothing while the command form is open.
 */
function closeSearchTab() {
  if (isSearchFormOpen()) {
    return;
  }
  const wasActive = uiState.activeTab === "search";
  const returnTab = PERSISTABLE_TABS.includes(uiState.searchReturnTab) ? uiState.searchReturnTab : "commands";
  uiState.searchOpen = false;
  uiState.searchReturnTab = null;
  resetSearchState();
  if (wasActive) {
    uiState.activeTab = returnTab;
  }
  render();
}

/**
 * Applies a pending (debounced) re-render right away.
 */
function flushSearchRender() {
  if (searchRenderTimer !== null) {
    clearTimeout(searchRenderTimer);
    searchRenderTimer = null;
    render();
  }
}

/**
 * Highlights the next or previous result and scrolls it into view.
 * @param {number} delta 1 for next, -1 for previous
 */
function moveSearchActive(delta) {
  flushSearchRender();
  const results = getSearchResults();
  const next = stepSearchIndex(getSearchActiveIndex(results), delta, results.length);
  if (next < 0) {
    return;
  }
  const commandId = results[next].command.id;
  selectCommandRow(commandId);
  const row = document.querySelector(`tr[data-command-id="${commandId}"]`);
  if (row) {
    row.scrollIntoView({ block: "nearest" });
  }
  updateSearchCount();
}

function updateSearchCount() {
  const countEl = document.getElementById("search-count");
  if (!countEl) {
    return;
  }
  const results = getSearchResults();
  countEl.textContent = getSearchCountLabel(uiState.searchQuery, results.length, getSearchActiveIndex(results));
}

function bindSearchTabEvents() {
  const input = document.getElementById("search-input");
  if (!input) {
    return;
  }

  let composing = false;
  function scheduleRender() {
    if (searchRenderTimer !== null) {
      clearTimeout(searchRenderTimer);
    }
    searchRenderTimer = setTimeout(function () {
      searchRenderTimer = null;
      render();
    }, 120);
  }

  input.addEventListener("input", function () {
    uiState.searchQuery = input.value;
    uiState.searchSelectedCommandRowId = null;
    if (!composing) {
      scheduleRender();
    }
  });
  // An input method (IME) builds a word in several steps; rebuilding the page in
  // between would cancel it, so results refresh when the word is finished.
  input.addEventListener("compositionstart", function () {
    composing = true;
  });
  input.addEventListener("compositionend", function () {
    composing = false;
    scheduleRender();
  });

  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      moveSearchActive(1);
    } else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) {
      e.preventDefault();
      moveSearchActive(-1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (uiState.searchQuery) {
        uiState.searchQuery = "";
        uiState.searchSelectedCommandRowId = null;
        render();
      } else {
        closeSearchTab();
      }
    }
  });

  const prevButton = document.getElementById("btn-search-prev");
  const nextButton = document.getElementById("btn-search-next");
  if (prevButton) {
    prevButton.addEventListener("click", function () {
      moveSearchActive(-1);
    });
  }
  if (nextButton) {
    nextButton.addEventListener("click", function () {
      moveSearchActive(1);
    });
  }

  bindCustomSelect("search-category-select", "search-category-btn", "search-category-menu", function (value) {
    uiState.searchCategoryId = value;
    uiState.searchSelectedCommandRowId = null;
    render();
  });

  // The generic row selection (bindRowSelectionEvents) highlights the clicked row;
  // the counter follows it.
  document.querySelectorAll("tr[data-command-id]").forEach(function (row) {
    row.addEventListener("click", updateSearchCount);
  });
}

// Ctrl+F (Cmd+F on macOS) opens the Search tab from anywhere in the panel.
document.addEventListener("keydown", function (e) {
  if (!isSearchShortcut(e) || isSearchBlocked()) {
    return;
  }
  e.preventDefault();
  openSearchTab();
});
