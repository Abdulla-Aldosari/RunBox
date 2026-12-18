/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/render.js
// Master render() orchestrator, state hydration, and all event binding entry points.
// Loads after all tab and modal files.

/**
 * Hydrates the global `state` object from the extension payload.
 * Called on every 'state' message from the extension.
 * Also initializes scope drafts/commandRemember for all known command IDs.
 * @param {object} payload - Data payload from the extension
 */
function hydrateState(payload) {
  const prevWorkspaceFolder = state.workspaceFolder;
  state.data = payload && payload.data ? payload.data : state.data;
  state.globalCommandsFile = payload && payload.globalCommandsFile ? payload.globalCommandsFile : "";
  state.workspaceFolder = payload ? payload.workspaceFolder : null;
  state.commandVariables = payload && payload.commandVariables ? payload.commandVariables : { commands: {} };
  state.globalCommandVariables = payload && payload.globalCommandVariables ? payload.globalCommandVariables : { commands: {} };

  state.terminalProfiles = payload && payload.terminalProfiles ? payload.terminalProfiles : { defaultProfile: "", profiles: [] };
  state.autoVariables = payload && Array.isArray(payload.autoVariables) ? payload.autoVariables : [];
  state.autoVariablesSettings = payload && payload.autoVariablesSettings ? payload.autoVariablesSettings : {};
  state.globalFavorites = payload && Array.isArray(payload.globalFavorites) ? payload.globalFavorites : [];
  state.localFavorites = payload && Array.isArray(payload.localFavorites) ? payload.localFavorites : [];
  state.workspaceFolders = payload && Array.isArray(payload.workspaceFolders) ? payload.workspaceFolders : [];
  state.workspaceId = payload && typeof payload.workspaceId === "string" ? payload.workspaceId : "";
  state.workspaceCommands = payload && payload.workspaceCommands ? payload.workspaceCommands : { groups: [], commands: [] };
  state.aiOutputLanguages = payload && Array.isArray(payload.aiOutputLanguages) ? payload.aiOutputLanguages : [];
  state.aiExplainLanguage = payload && typeof payload.aiExplainLanguage === "string" ? payload.aiExplainLanguage : "English";

  // Apply the workspace's saved UI selection preferences (active tab, selected
  // category/group, favorites scope) only once, on the very first "state" message
  // (right after "ready"). Every later "state" message (triggered by saves, file
  // watchers, or another window's edits) must leave the user's current in-session
  // selections untouched. See uiPreferencesHydrated (media/state.js) for why.
  if (!uiPreferencesHydrated) {
    uiPreferencesHydrated = true;
    const uiPreferences = Object.assign({}, UI_PREFERENCE_DEFAULTS, payload && payload.uiPreferences);
    uiState.activeTab = PERSISTABLE_TABS.includes(uiPreferences.selectedTab) ? uiPreferences.selectedTab : UI_PREFERENCE_DEFAULTS.selectedTab;
    uiState.selectedCategoryId = uiPreferences.selectedCategoryId;
    uiState.selectedGroupId = uiPreferences.selectedGroupId;
    uiState.categoriesSelectedGroupId = uiPreferences.categoriesSelectedGroupId;
    uiState.favoritesScope = uiPreferences.favoritesScope;
  }

  // If no workspace, force scope to 'global'
  if (!state.workspaceFolder && uiState.favoritesScope === "local") {
    uiState.favoritesScope = "global";
  }

  const workspaceFolderChanged = state.workspaceFolder !== prevWorkspaceFolder;
  const localCmds = state.commandVariables.commands || {};
  const globalCmds = state.globalCommandVariables.commands || {};
  const allCommandIds = new Set([...Object.keys(localCmds), ...Object.keys(globalCmds)]);

  // Local/Global drafts mirror disk: every "state" message (including those
  // triggered by another VS Code window's saves) refreshes them, so this window
  // never shows, or later re-saves, stale values. The previously drafted ids are
  // included too, so values cleared elsewhere are cleared here as well. Drafts
  // with a save still in flight are kept until that save is confirmed. Open
  // editors are unaffected: the command form and the variable input modal edit
  // their own buffers, copied from these drafts when they open.
  const draftedIds = new Set([...allCommandIds, ...Object.keys(uiState.commandLocalDrafts), ...Object.keys(uiState.commandGlobalDrafts)]);
  draftedIds.forEach(function (commandId) {
    if (uiState.pendingVariableSaves[commandId]) {
      return;
    }
    uiState.commandLocalDrafts[commandId] = Object.assign({}, localCmds[commandId] || {});
    uiState.commandGlobalDrafts[commandId] = Object.assign({}, globalCmds[commandId] || {});
  });

  allCommandIds.forEach(function (commandId) {
    // Initialize scope preference (commandRemember)
    // Always refresh when workspace folder changes so local scope prefs reflect new folder's values
    if (!uiState.commandRemember[commandId] || workspaceFolderChanged) {
      const remembered = {};
      const globalVars = globalCmds[commandId] || {};
      const localVars = localCmds[commandId] || {};
      const allVarKeys = new Set([...Object.keys(localVars), ...Object.keys(globalVars)]);
      allVarKeys.forEach(function (key) {
        if (localVars[key]) {
          remembered[key] = "local"; // prefer local if local has a value
        } else if (globalVars[key]) {
          remembered[key] = "global"; // prefer global if only global has a value
        } else {
          remembered[key] = "off";
        }
      });
      uiState.commandRemember[commandId] = remembered;
    }
  });
}

/**
 * Ensures selectedCategoryId, selectedGroupId, and categoriesSelectedGroupId point
 * to valid existing items. Falls back to the first category / 'all' group if the
 * saved selection is stale.
 */
function ensureSelectionDefaults() {
  const categories = state.data.categories || [];

  // "Current Workspace" is a valid selection whenever a workspace folder is open,
  // regardless of whether any real categories exist.
  if (uiState.selectedCategoryId === CURRENT_WORKSPACE_CATEGORY_ID) {
    if (!state.workspaceFolder) {
      uiState.selectedCategoryId = categories[0] ? categories[0].id : "";
      uiState.selectedGroupId = "all";
      uiState.categoriesSelectedGroupId = "all";
    }
    return;
  }

  if (!categories.length) {
    uiState.selectedCategoryId = "";
    uiState.selectedGroupId = "all";
    uiState.categoriesSelectedGroupId = "all";
    return;
  }

  if (
    !categories.some(function (category) {
      return category.id === uiState.selectedCategoryId;
    })
  ) {
    uiState.selectedCategoryId = categories[0].id;
  }

  const groups = getSelectedCategoryGroups();

  if (
    uiState.selectedGroupId !== "all" &&
    !groups.some(function (group) {
      return group.id === uiState.selectedGroupId;
    })
  ) {
    uiState.selectedGroupId = "all";
  }

  if (
    uiState.categoriesSelectedGroupId !== "all" &&
    !groups.some(function (group) {
      return group.id === uiState.categoriesSelectedGroupId;
    })
  ) {
    uiState.categoriesSelectedGroupId = "all";
  }
}

/**
 * Renders the workspace label bar below the header.
 * - Single-root or no workspace: plain read-only text label.
 * - Multi-root workspace: an interactive custom-select dropdown that lets the
 *   user pick the active folder. The current folder is pre-selected.
 * @returns {string} HTML string
 */
function renderWorkspaceLabel() {
  if (state.workspaceFolders.length > 1) {
    const options = state.workspaceFolders.map(function (f) {
      return { value: f.fsPath, label: f.name };
    });
    const currentFsPath = state.workspaceFolder || (state.workspaceFolders[0] && state.workspaceFolders[0].fsPath) || "";
    return `
      <div class="workspace-selector-bar">
        <span class="workspace-selector-label">${icons.folder} Workspace folder:</span>
        ${renderCustomSelect("workspace-folder-select", "workspace-folder-btn", "workspace-folder-menu", options, currentFsPath, "cs-btn-sm")}
      </div>
    `;
  }
  return `<p class="workspace-label">Workspace: <code>${escapeHtml(state.workspaceFolder || "No workspace open")}</code></p>`;
}

/**
 * Full re-render of the app. Rebuilds innerHTML of #app and re-binds all events.
 * Called after any state change. Also handles pending scroll highlights.
 */
function render() {
  ensureSelectionDefaults();
  ensureSearchDefaults();

  const app = document.getElementById("app");

  // ─── Dev Tools Overlay (Development Mode Only) ───────────────────────────────
  // When uiState.devToolsOpen is true, delegate rendering entirely to the Dev Tools
  // system (media/dev/index.js) instead of the normal app UI. The typeof guards
  // ensure zero-impact in production where renderDevToolsOverlay is never defined.
  if (uiState.devToolsOpen && typeof renderDevToolsOverlay === "function") {
    app.innerHTML = renderDevToolsOverlay();
    if (typeof bindDevToolsEvents === "function") {
      bindDevToolsEvents();
    }
    return;
  }

  // ─── Normal App UI Rendering ────────────────────────────────────────────────

  const selectedCategory = getSelectedCategory();
  const tableScrollSnapshot = captureTableScroll();
  const searchFocusSnapshot = captureSearchInputFocus();

  app.innerHTML = `
    <div class="layout">
      <header class="header">
        <h1>RunBox</h1>
        <div class="header-actions">
          ${typeof renderDevToolsOverlay === "function" ? `<button id="btn-open-dev-tools" class="btn small secondary" data-tooltip="Open Dev Tools">Dev Tools</button>` : ""}
          <button id="btn-open-search" class="btn small secondary icon-btn header-search-btn" type="button" aria-label="Search commands" data-tooltip="${isSearchFormOpen() ? "Finish editing to search" : `Search commands (${MOD_KEY_LABEL}+F)`}" ${isSearchFormOpen() ? "disabled" : ""}>${icons.search}</button>
          <div class="cs-wrap header-menu-wrap" id="header-menu-wrap">
            <button id="btn-header-menu" class="btn small secondary icon-btn header-menu-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="header-menu" aria-label="Settings and data files" data-tooltip="Settings and data files">${icons.settings}</button>
            <div class="cs-menu header-menu" id="header-menu" role="menu" aria-labelledby="btn-header-menu" hidden>
              <div class="col-toggle-header" role="presentation">Data Files</div>
              <button id="btn-open-local-data-file" class="header-menu-item" type="button" role="menuitem" tabindex="-1" ${state.workspaceFolder ? "" : `disabled data-tooltip="No workspace open"`}>Open Local Data JSON</button>
              <button id="btn-open-global-data-file" class="header-menu-item" type="button" role="menuitem" tabindex="-1">Open Global Data JSON</button>
              <button id="btn-open-commands-file" class="header-menu-item" type="button" role="menuitem" tabindex="-1">Open Global JSON</button>
              <div class="header-menu-separator" role="separator"></div>
              <button id="btn-ai-settings" class="header-menu-item" type="button" role="menuitem" tabindex="-1">${icons.aiSettings} AI Settings</button>
            </div>
          </div>
        </div>
      </header>
      ${renderWorkspaceLabel()}

      <section class="card tabs-section">
        <div class="tabs">
          <button class="tab d-focus ${!uiState.editingCommandId && uiState.activeTab === "recent" ? "active" : ""}" data-tab="recent">${icons.recent} Recent Commands</button>
          <button class="tab d-focus ${!uiState.editingCommandId && uiState.activeTab === "favorites" ? "active" : ""}" data-tab="favorites">${icons.heart} Favorites</button>
          <button class="tab d-focus ${!uiState.editingCommandId && uiState.activeTab === "categories" ? "active" : ""}" data-tab="categories">${icons.group} Categories & Groups</button>
          <button class="tab d-focus ${!uiState.editingCommandId && uiState.activeTab === "commands" ? "active" : ""}" data-tab="commands">${icons.command} Commands</button>
          ${renderSearchTabButton()}
          <button class="tab d-focus tab-push-right ${!uiState.editingCommandId && uiState.activeTab === "variables" ? "active" : ""}" data-tab="variables">${icons.variables} Variables</button>
        </div>
      </section>

      ${
        uiState.editingCommandId
          ? renderCommandForm("edit")
          : uiState.activeTab === "recent"
            ? renderRecentCommandsTab()
            : uiState.activeTab === "favorites"
              ? renderFavoritesTab()
              : uiState.activeTab === "categories"
                ? renderCategoriesTab()
                : uiState.activeTab === "commands"
                  ? renderCommandsTab(selectedCategory)
                  : uiState.activeTab === "add"
                    ? renderCommandForm("add")
                    : uiState.activeTab === "search"
                      ? renderSearchTab()
                      : uiState.activeTab === "variables"
                        ? renderVariablesTab()
                        : ""
      }
      ${renderVariableInputModal()}
      ${renderRunConfirmModal()}
      ${renderConnectionLostModal()}
      ${renderDeleteConfirmModal()}
      ${favoriteModalState.visible ? renderFavoriteModal() : ""}
      ${unfavoriteConfirmState.visible ? renderUnfavoriteConfirmModal() : ""}
      ${editConflictState.visible ? renderEditConflictModal() : ""}
      ${aiState.view === "settings" ? renderAiSettingsModal() : ""}
      ${aiState.view === "prompt" ? renderAiPromptModal() : ""}
      ${aiState.view === "loading" ? renderAiLoadingOverlay() : ""}
      ${aiState.view === "results" ? renderAiResultsModal() : ""}
      ${aiProviderSetupModalState.visible ? renderAiProviderSetupModal() : ""}
      ${enumManagerState.visible ? renderEnumManagerModal() : ""}
    </div>
  `;

  // Rebuilding #app resets the table scroll area to the top; keep the user's
  // position when the same table view is re-rendered.
  restoreTableScroll(tableScrollSnapshot);
  paintNotice();
  bindEvents();
  restoreSearchInputFocus(searchFocusSnapshot);
  // Auto-resize template textareas and initialize syntax highlight overlay
  document.querySelectorAll(".template-textarea").forEach(function (el) {
    autoResizeTextarea(el);
    updateTemplateHighlight(el);
    el.addEventListener("scroll", function () {
      const h = el.previousElementSibling;
      if (h && h.classList.contains("template-highlight")) {
        h.scrollTop = el.scrollTop;
      }
    });
  });
  bindAiSettingsEvents();
  bindAiGenerateEvents();
  bindCmdTitleLinks();
  if (enumManagerState.visible) {
    bindEnumManagerEvents();
  }

  // Scroll & highlight a pending row (set before render() was called)
  if (uiState.pendingScrollCommandId) {
    const _pendingId = uiState.pendingScrollCommandId;
    uiState.pendingScrollCommandId = null;
    setTimeout(function () {
      scrollToAndHighlight(_pendingId);
    }, 30);
  }

  // render() rebuilds the DOM, which can drop focus from a variable field without a
  // reliable focusout event, so re-sync the focus state reported to the extension.
  reportVariableFieldFocus();
}

// ─── Modal Dismiss Handlers ───────────────────────────────────────────────────

/**
 * Binds click-outside-to-dismiss behaviour for all modal overlays.
 * Each overlay uses data-dismiss-on-outside-click="true|false" to opt in/out.
 * Handlers are defined in modalDismissHandlers keyed by overlay id.
 */
const modalDismissHandlers = {
  "categories-modal-overlay": function () {
    categoriesModalState = { visible: false, mode: null, value: "" };
    render();
  },
  "enum-manager-overlay": function () {
    enumManagerState = {
      visible: false,
      varName: "",
      enumValues: [],
      editIndex: null,
      editTitle: "",
      editValue: "",
      editDescription: "",
    };
    render();
  },
  "ai-settings-overlay": function () {
    aiState.view = null;
    aiState.apiKeyInput = "";
    aiState.modelsLoading = false;
    render();
  },
  "ai-prompt-overlay": function () {
    aiState.view = null;
    aiState.error = "";
    aiState.prompt = "";
    render();
  },
  "ai-results-overlay": function () {
    aiState.view = null;
    aiState.result = null;
    aiState.warnings = [];
    aiState.error = "";
    render();
  },
  "run-confirm-overlay": function () {
    runConfirmState = {
      commandId: null,
      resolvedCommand: "",
      selectedShellPath: null,
      selectedShellName: null,
    };
    render();
  },
  "variable-input-overlay": function () {
    variableInputState = {
      commandId: null,
      action: null,
      missingVariables: [],
      inputValues: {},
      rememberFlags: {},
      localScopeBuffer: {},
      globalScopeBuffer: {},
      sessionScopeBuffer: {},
      returnToRunConfirm: false,
    };
    render();
  },
  "delete-confirm-overlay": function () {
    deleteConfirmState = { type: null, id: null, title: "", template: "" };
    render();
  },
  "ai-loading-overlay": function () {
    // No dismiss action for loading overlay
  },
  "ai-provider-setup-overlay": function () {
    aiProviderSetupModalState = { visible: false, providerName: null };
    render();
  },
};

function bindModalDismiss() {
  // --- Overlays that dismiss on outside click (true) ---
  document.querySelectorAll('.modal-overlay[data-dismiss-on-outside-click="true"]').forEach(function (overlay) {
    const handler = modalDismissHandlers[overlay.id];
    if (handler) {
      overlay.addEventListener("pointerdown", function (e) {
        if (e.target === overlay) {
          handler();
        }
      });
    }
  });

  // --- Overlays that do NOT dismiss (false) — flash the border instead ---
  document.querySelectorAll('.modal-overlay[data-dismiss-on-outside-click="false"]').forEach(function (overlay) {
    overlay.addEventListener("pointerdown", function (e) {
      if (e.target === overlay) {
        const box = overlay.querySelector(".modal-box");
        if (box) {
          box.classList.remove("modal-box-flash");
          void box.offsetWidth; // force reflow to restart animation
          box.classList.add("modal-box-flash");
          box.addEventListener(
            "animationend",
            function () {
              box.classList.remove("modal-box-flash");
            },
            { once: true }
          );
        }
      }
    });
  });
}

// ─── Master Event Binder ──────────────────────────────────────────────────────

function bindEvents() {
  bindTopActions();
  bindTabs();
  bindModalDismiss();

  // If currently editing, only bind the command form events (regardless of activeTab)
  if (uiState.editingCommandId) {
    bindCommandFormEvents("edit");
    bindCommandActionButtons();
    return;
  }

  if (uiState.activeTab === "recent") {
    bindRecentTabEvents();
  }

  if (uiState.activeTab === "categories") {
    bindCategoriesTabEvents();
  }

  if (uiState.activeTab === "commands") {
    bindCommandsTabEvents();
  }

  if (uiState.activeTab === "add") {
    bindCommandFormEvents("add");
  }

  if (uiState.activeTab === "favorites") {
    bindFavoritesTabEvents();
  }

  if (uiState.activeTab === "variables") {
    bindVariablesTabEvents();
  }

  if (uiState.activeTab === "search") {
    bindSearchTabEvents();
  }

  bindCommandActionButtons();
  bindRowSelectionEvents();
}

/**
 * Binds click events on command rows (tr[data-command-id]) in the active tab
 * using capture phase so the row selection fires before any button handlers
 * on nested elements (buttons, links, actions-cell).
 * Clicking a row or any element inside it will select/highlight that row.
 */
function bindRowSelectionEvents() {
  const tab = uiState.activeTab;
  if (tab !== "recent" && tab !== "favorites" && tab !== "commands" && tab !== "search") {
    return;
  }
  document.querySelectorAll("tr[data-command-id]").forEach(function (row) {
    row.addEventListener(
      "click",
      function () {
        selectCommandRow(row.dataset.commandId);
      },
      true
    );
  });
}

function bindTopActions() {
  const openDevToolsButton = document.getElementById("btn-open-dev-tools");
  if (openDevToolsButton) {
    openDevToolsButton.addEventListener("click", function () {
      uiState.devToolsOpen = true;
      render();
    });
  }

  const openCommandsFileButton = document.getElementById("btn-open-commands-file");
  const openGlobalDataFileButton = document.getElementById("btn-open-global-data-file");
  const openLocalDataFileButton = document.getElementById("btn-open-local-data-file");

  if (openCommandsFileButton) {
    openCommandsFileButton.addEventListener("click", function () {
      vscode.postMessage({ type: "openCommandsFile" });
    });
  }

  if (openGlobalDataFileButton) {
    openGlobalDataFileButton.addEventListener("click", function () {
      vscode.postMessage({ type: "openGlobalDataFile" });
    });
  }

  if (openLocalDataFileButton) {
    openLocalDataFileButton.addEventListener("click", function () {
      vscode.postMessage({ type: "openLocalDataFile" });
    });
  }

  const openSearchButton = document.getElementById("btn-open-search");
  if (openSearchButton) {
    openSearchButton.addEventListener("click", openSearchTab);
  }

  bindHeaderMenu();

  // Workspace folder selector — only present in multi-root workspaces
  if (state.workspaceFolders.length > 1) {
    bindCustomSelect("workspace-folder-select", "workspace-folder-btn", "workspace-folder-menu", function (fsPath) {
      vscode.postMessage({ type: "setActiveWorkspaceFolder", payload: { fsPath } });
    });
  }
}

// Gear menu in the header (data files + AI Settings). Each item keeps its own
// click handler; this only opens/closes the menu and handles the keyboard.
function bindHeaderMenu() {
  const wrap = document.getElementById("header-menu-wrap");
  const button = document.getElementById("btn-header-menu");
  const menu = document.getElementById("header-menu");
  if (!wrap || !button || !menu) {
    return;
  }

  function getItems() {
    return Array.from(menu.querySelectorAll(".header-menu-item:not(:disabled)"));
  }

  function onOutsidePointerDown(e) {
    if (!wrap.contains(e.target)) {
      closeMenu(false);
    }
  }

  function openMenu(focusIndex) {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", onOutsidePointerDown, true);
    const items = getItems();
    if (typeof focusIndex === "number" && items.length) {
      items[(focusIndex + items.length) % items.length].focus();
    }
  }

  function closeMenu(returnFocus) {
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutsidePointerDown, true);
    if (returnFocus) {
      button.focus();
    }
  }

  button.addEventListener("click", function (e) {
    e.stopPropagation();
    if (menu.hidden) {
      // A keyboard click (Enter/Space) reports detail 0: move focus into the menu.
      openMenu(e.detail === 0 ? 0 : undefined);
    } else {
      closeMenu(false);
    }
  });

  button.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openMenu(e.key === "ArrowDown" ? 0 : -1);
    }
  });

  // Close after an item runs its own handler (bound elsewhere on the same element).
  menu.addEventListener("click", function (e) {
    if (e.target.closest(".header-menu-item:not(:disabled)")) {
      closeMenu(false);
    }
  });

  wrap.addEventListener("keydown", function (e) {
    if (menu.hidden) {
      return;
    }
    if (e.key === "Escape") {
      // Keep the document-level Escape handlers (e.g. sort mode) from also firing.
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key === "Tab") {
      closeMenu(false);
      return;
    }
    const items = getItems();
    const current = items.indexOf(document.activeElement);
    if (current === -1 || !items.length) {
      return;
    }
    let next = -1;
    if (e.key === "ArrowDown") {
      next = (current + 1) % items.length;
    } else if (e.key === "ArrowUp") {
      next = (current - 1 + items.length) % items.length;
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = items.length - 1;
    }
    if (next !== -1) {
      e.preventDefault();
      items[next].focus();
    }
  });
}

function bindTabs() {
  const closeSearchButton = document.getElementById("btn-close-search");
  if (closeSearchButton) {
    closeSearchButton.addEventListener("click", closeSearchTab);
  }

  document.querySelectorAll(".tab").forEach(function (tabButton) {
    tabButton.addEventListener("click", function () {
      const nextTab = tabButton.dataset.tab;

      // Leaving the Command form (add or edit) → stop the resize listener bound
      // by bindTemplateResizeListener() so it never lingers on other tabs.
      // Safe to call even when no listener is currently bound.
      if ((uiState.editingCommandId || uiState.activeTab === "add") && nextTab !== uiState.activeTab) {
        unbindTemplateResizeListener();
      }

      // Switching tabs while editing → clear buffer and discard editing state
      if (uiState.editingCommandId && nextTab !== uiState.activeTab) {
        commandFormBuffer.clear();
        uiState.editingCommandId = null;
        uiState.editSourceTab = null;
      }

      // Exit sort mode when switching away from commands tab
      if (uiState.sortingMode && nextTab !== "commands") {
        uiState.sortingMode = false;
      }

      uiState.activeTab = nextTab;
      // Persist only the main saveable tabs (not 'add' which is a transient form state)
      if (PERSISTABLE_TABS.includes(nextTab)) {
        saveUiPreference("selectedTab", nextTab);
      }
      render();
    });
  });
}
