const DATA_URL = "./data/checklist-data.json";
const ACCEPTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const ACCEPTED_IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".gif"];
const MAX_IMAGE_FILE_BYTES = 1024 * 1024 * 2;
const MAX_POSTMAN_COLLECTION_BYTES = 1024 * 1024 * 5;
const {
  DEFAULT_SCOPE,
  ENCRYPTED_STORAGE_KEY,
  ENCRYPTED_STORAGE_VERSION,
  LEGACY_PROGRESS_STORAGE_KEY,
  LEGACY_SCOPE_STORAGE_KEY,
  SESSION_PASSPHRASE_KEY,
  decryptStoredState,
  encryptStoredState,
  escapeHtml,
  isPlainObject,
  isSafeImageDataUrl,
  mergeScopeWithDefaults,
  normalizeCollapsedState,
  normalizeEvidenceAssets,
  normalizeNotes,
  normalizeProgressStore,
  stripLegacySeedScope,
  toSafeExternalUrl,
} = window.AppCore;

const NOTES_TEMPLATE = [
  ["scopeUrl", "Hosts", "full"],
  ["scopeAccount", "Roles", ""],
  ["scopeApi", "APIs", "full"],
  ["scopeTenant", "Sections", ""],
  ["observations", "Key observations", "full"],
  ["evidence", "Evidence captured and where it was saved", "full"],
  ["followUp", "Follow-up checks", "full"],
  ["outcome", "Outcome summary, finding, remediation, retest", "full"],
];

const SCOPED_SELECTION_FIELDS = new Set(["scopeUrl", "scopeAccount", "scopeApi", "scopeTenant"]);
const SCOPE_RICH_TEXT_FIELDS = new Set(["outOfScope", "constraints", "notes"]);

const SCOPE_TEMPLATE = [
  ["targetName", "Application / target name", ""],
  ["environment", "Environment", ""],
  ["outOfScope", "Out-of-scope items", "full"],
  ["constraints", "Testing constraints / approvals", "full"],
  ["notes", "Scope notes", "full"],
];

const state = {
  data: null,
  progress: {},
  collapsed: {},
  scope: {},
  activeEvidenceField: null,
  sectionPasteOpen: false,
  hostPasteOpen: false,
  accountPasteOpen: false,
  apiPasteOpen: false,
  page: "checklist",
  filters: {
    search: "",
    priority: "all",
    status: "all",
    category: "all",
  },
  security: {
    status: "loading",
    hasEncryptedStore: false,
    hasLegacyData: false,
    pendingImportRecord: null,
    pendingLegacyProgress: {},
    pendingLegacyScope: null,
    passphrase: "",
    message: "",
    startupError: "",
  },
};

const els = {
  appTitle: document.querySelector("#app-title"),
  appShell: document.querySelector(".app-shell"),
  search: document.querySelector("#search"),
  priorityFilter: document.querySelector("#priority-filter"),
  statusFilter: document.querySelector("#status-filter"),
  categoryList: document.querySelector("#category-list"),
  summary: document.querySelector("#summary"),
  scopeGrid: document.querySelector("#scope-grid"),
  sectionTableBody: document.querySelector("#section-table-body"),
  addSectionRow: document.querySelector("#add-section-row"),
  pasteSectionTable: document.querySelector("#paste-section-table"),
  sectionPastePanel: document.querySelector("#section-paste-panel"),
  sectionPasteInput: document.querySelector("#section-paste-input"),
  importSectionTable: document.querySelector("#import-section-table"),
  cancelSectionPaste: document.querySelector("#cancel-section-paste"),
  hostTableBody: document.querySelector("#host-table-body"),
  addHostRow: document.querySelector("#add-host-row"),
  pasteHostTable: document.querySelector("#paste-host-table"),
  hostPastePanel: document.querySelector("#host-paste-panel"),
  hostPasteInput: document.querySelector("#host-paste-input"),
  importHostTable: document.querySelector("#import-host-table"),
  cancelHostPaste: document.querySelector("#cancel-host-paste"),
  accountTableBody: document.querySelector("#account-table-body"),
  addAccountRow: document.querySelector("#add-account-row"),
  pasteAccountTable: document.querySelector("#paste-account-table"),
  accountPastePanel: document.querySelector("#account-paste-panel"),
  accountPasteInput: document.querySelector("#account-paste-input"),
  importAccountTable: document.querySelector("#import-account-table"),
  cancelAccountPaste: document.querySelector("#cancel-account-paste"),
  apiTableBody: document.querySelector("#api-table-body"),
  addApiRow: document.querySelector("#add-api-row"),
  pasteApiTable: document.querySelector("#paste-api-table"),
  apiPastePanel: document.querySelector("#api-paste-panel"),
  apiPasteInput: document.querySelector("#api-paste-input"),
  importApiTable: document.querySelector("#import-api-table"),
  cancelApiPaste: document.querySelector("#cancel-api-paste"),
  choosePostmanCollection: document.querySelector("#choose-postman-collection"),
  importPostmanCollection: document.querySelector("#import-postman-collection"),
  exportApiLatex: document.querySelector("#export-api-latex"),
  checklistPage: document.querySelector("#checklist-page"),
  scopePage: document.querySelector("#scope-page"),
  navChecklist: document.querySelector("#nav-checklist"),
  navScope: document.querySelector("#nav-scope"),
  resultsMeta: document.querySelector("#results-meta"),
  testCaseList: document.querySelector("#test-case-list"),
  template: document.querySelector("#test-case-template"),
  exportProgress: document.querySelector("#export-progress"),
  resetProgress: document.querySelector("#reset-progress"),
  lockSession: document.querySelector("#lock-session"),
};

bootstrap();

let searchRenderTimer = null;

async function bootstrap() {
  state.page = document.body.dataset.appPage === "scope" ? "scope" : "checklist";
  const sessionPassphrase = sessionStorage.getItem(SESSION_PASSPHRASE_KEY);
  if (!sessionPassphrase) {
    redirectToProtectedStorage();
    return;
  }
  bindEvents();
  state.security.passphrase = sessionPassphrase;
  state.security.status = "unlocked";
  try {
    const encryptedRecord = loadEncryptedRecord();
    if (!encryptedRecord) {
      redirectToProtectedStorage();
      return;
    }
    const decrypted = await decryptStoredState(encryptedRecord, sessionPassphrase);
    hydrateStateFromBundle(decrypted);
    await ensureAppDataLoaded();
    state.security.startupError = "";
    render();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Failed to load checklist data")) {
      state.security.startupError = error.message;
      render();
      return;
    }
    sessionStorage.removeItem(SESSION_PASSPHRASE_KEY);
    redirectToProtectedStorage();
  }
}

function bindEvents() {
  if (els.search) {
    els.search.addEventListener("input", (event) => {
      state.filters.search = event.target.value.trim().toLowerCase();
      window.clearTimeout(searchRenderTimer);
      searchRenderTimer = window.setTimeout(() => {
        render();
      }, 120);
    });
  }

  if (els.priorityFilter) {
    els.priorityFilter.addEventListener("change", (event) => {
      state.filters.priority = event.target.value;
      render();
    });
  }

  if (els.statusFilter) {
    els.statusFilter.addEventListener("change", (event) => {
      state.filters.status = event.target.value;
      render();
    });
  }

  if (els.exportProgress) {
    els.exportProgress.addEventListener("click", exportProgress);
  }
  if (els.pasteSectionTable && els.sectionPasteInput) {
    els.pasteSectionTable.addEventListener("click", () => {
      state.sectionPasteOpen = true;
      renderScope();
      els.sectionPasteInput.focus();
    });
  }
  if (els.importSectionTable) {
    els.importSectionTable.addEventListener("click", importSectionTableFromPaste);
  }
  if (els.cancelSectionPaste && els.sectionPasteInput) {
    els.cancelSectionPaste.addEventListener("click", () => {
      state.sectionPasteOpen = false;
      els.sectionPasteInput.value = "";
      renderScope();
    });
  }
  if (els.addSectionRow) {
    els.addSectionRow.addEventListener("click", () => {
      const next = Array.isArray(state.scope.sectionInventory) ? [...state.scope.sectionInventory] : [];
      next.push({ id: crypto.randomUUID(), section: "", notes: "" });
      state.scope.sectionInventory = next;
      syncDerivedScopeFields();
      saveScope();
      renderScope();
    });
  }
  if (els.pasteHostTable && els.hostPasteInput) {
    els.pasteHostTable.addEventListener("click", () => {
      state.hostPasteOpen = true;
      renderScope();
      els.hostPasteInput.focus();
    });
  }
  if (els.importHostTable) {
    els.importHostTable.addEventListener("click", importHostTableFromPaste);
  }
  if (els.cancelHostPaste && els.hostPasteInput) {
    els.cancelHostPaste.addEventListener("click", () => {
      state.hostPasteOpen = false;
      els.hostPasteInput.value = "";
      renderScope();
    });
  }
  if (els.addHostRow) {
    els.addHostRow.addEventListener("click", () => {
      const next = Array.isArray(state.scope.hostInventory) ? [...state.scope.hostInventory] : [];
      next.push({ id: crypto.randomUUID(), host: "", notes: "" });
      state.scope.hostInventory = next;
      syncDerivedScopeFields();
      saveScope();
      renderScope();
    });
  }
  if (els.pasteAccountTable && els.accountPasteInput) {
    els.pasteAccountTable.addEventListener("click", () => {
      state.accountPasteOpen = true;
      renderScope();
      els.accountPasteInput.focus();
    });
  }
  if (els.importAccountTable) {
    els.importAccountTable.addEventListener("click", importAccountTableFromPaste);
  }
  if (els.cancelAccountPaste && els.accountPasteInput) {
    els.cancelAccountPaste.addEventListener("click", () => {
      state.accountPasteOpen = false;
      els.accountPasteInput.value = "";
      renderScope();
    });
  }
  if (els.addAccountRow) {
    els.addAccountRow.addEventListener("click", () => {
      const next = Array.isArray(state.scope.accountInventory) ? [...state.scope.accountInventory] : [];
      next.push({ id: crypto.randomUUID(), role: "", identifier: "", notes: "" });
      state.scope.accountInventory = next;
      saveScope();
      renderScope();
    });
  }
  if (els.pasteApiTable && els.apiPasteInput) {
    els.pasteApiTable.addEventListener("click", () => {
      state.apiPasteOpen = true;
      renderScope();
      els.apiPasteInput.focus();
    });
  }
  if (els.importApiTable) {
    els.importApiTable.addEventListener("click", importApiTableFromPaste);
  }
  if (els.choosePostmanCollection && els.importPostmanCollection) {
    els.choosePostmanCollection.addEventListener("click", () => {
      els.importPostmanCollection.click();
    });
  }
  if (els.importPostmanCollection) {
    els.importPostmanCollection.addEventListener("change", importPostmanCollection);
  }
  if (els.exportApiLatex) {
    els.exportApiLatex.addEventListener("click", exportApiLatex);
  }
  if (els.cancelApiPaste && els.apiPasteInput) {
    els.cancelApiPaste.addEventListener("click", () => {
      state.apiPasteOpen = false;
      els.apiPasteInput.value = "";
      renderScope();
    });
  }
  if (els.addApiRow) {
    els.addApiRow.addEventListener("click", () => {
      const next = Array.isArray(state.scope.apiInventory) ? [...state.scope.apiInventory] : [];
      next.push({ id: crypto.randomUUID(), group: "", method: "", path: "", notes: "" });
      state.scope.apiInventory = next;
      saveScope();
      renderScope();
    });
  }
  if (els.navChecklist) {
    els.navChecklist.addEventListener("click", () => {
      window.location.href = "./checklist.html";
    });
  }
  if (els.navScope) {
    els.navScope.addEventListener("click", () => {
      window.location.href = "./scope.html";
    });
  }
  if (els.lockSession) {
    els.lockSession.addEventListener("click", lockSession);
  }
  if (els.resetProgress) {
    els.resetProgress.addEventListener("click", () => {
      const confirmed = window.confirm("Reset the local app state, including checklist progress and scope?");
      if (!confirmed) return;
      clearStoredAppState();
      sessionStorage.removeItem(SESSION_PASSPHRASE_KEY);
      state.progress = {};
      state.collapsed = {};
      state.scope = structuredClone(DEFAULT_SCOPE);
      state.sectionPasteOpen = false;
      state.hostPasteOpen = false;
      state.accountPasteOpen = false;
      state.apiPasteOpen = false;
      state.page = "scope";
      state.security.passphrase = "";
      state.security.hasEncryptedStore = false;
      state.security.hasLegacyData = false;
      state.security.pendingImportRecord = null;
      state.security.pendingLegacyProgress = {};
      state.security.pendingLegacyScope = null;
      state.security.status = "setup";
      state.security.message = "";
      redirectToProtectedStorage();
    });
  }

  document.addEventListener("paste", async (event) => {
    const imageFiles = extractImageFilesFromPaste(event);
    if (!imageFiles.length || !state.activeEvidenceField) return;
    event.preventDefault();
    await state.activeEvidenceField.handleImageInsert(imageFiles);
  });
}

async function lockSession() {
  await persistEncryptedState({ immediate: true });
  state.security.passphrase = "";
  state.security.pendingImportRecord = null;
  state.security.pendingLegacyProgress = {};
  state.security.pendingLegacyScope = null;
  sessionStorage.removeItem(SESSION_PASSPHRASE_KEY);
  state.security.message = "";
  state.activeEvidenceField = null;
  redirectToProtectedStorage();
}

function loadLegacyProgress() {
  try {
    return normalizeProgressStore(JSON.parse(localStorage.getItem(LEGACY_PROGRESS_STORAGE_KEY) || "{}"));
  } catch {
    return {};
  }
}

function loadLegacyRawScope() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_SCOPE_STORAGE_KEY) || "null");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function loadScope(savedScope = loadLegacyRawScope()) {
  if (savedScope && Object.keys(savedScope).length) return mergeScopeWithDefaults(stripLegacySeedScope(savedScope));
  return structuredClone(DEFAULT_SCOPE);
}

function saveProgress() {
  queuePersistAppState();
}

function saveScope() {
  queuePersistAppState();
}

function hydrateStateFromBundle(bundle) {
  state.progress = normalizeProgressStore(bundle?.progress);
  state.collapsed = normalizeCollapsedState(bundle?.collapsed);
  state.scope = loadScope(bundle?.scope || null);
  state.page = document.body.dataset.appPage === "scope" ? "scope" : "checklist";
}

function getSerializableAppState() {
  return {
    version: ENCRYPTED_STORAGE_VERSION,
    progress: normalizeProgressStore(state.progress),
    collapsed: normalizeCollapsedState(state.collapsed),
    scope: mergeScopeWithDefaults(state.scope || {}),
  };
}

let persistTimer = null;
let persistInFlight = Promise.resolve();

function queuePersistAppState() {
  if (state.security.status !== "unlocked" || !state.security.passphrase) return;
  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistEncryptedState();
  }, 120);
}

async function persistEncryptedState({ immediate = false } = {}) {
  if (state.security.status !== "unlocked" && !immediate) return;
  if (!state.security.passphrase) return;
  if (persistTimer) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  const snapshot = getSerializableAppState();
  persistInFlight = persistInFlight
    .catch(() => {})
    .then(async () => {
      const encrypted = await encryptStoredState(snapshot, state.security.passphrase);
      localStorage.setItem(ENCRYPTED_STORAGE_KEY, JSON.stringify(encrypted));
    });
  await persistInFlight;
}

async function ensureAppDataLoaded() {
  if (state.data) return state.data;
  const response = await fetch(DATA_URL);
  if (!response.ok) {
    throw new Error(`Failed to load checklist data (${response.status})`);
  }
  state.data = await response.json();
  return state.data;
}

function redirectToProtectedStorage(nextPage = "") {
  const target = nextPage
    ? `./protected-storage.html?next=${encodeURIComponent(nextPage)}`
    : "./protected-storage.html";
  window.location.href = target;
}

function loadEncryptedRecord() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ENCRYPTED_STORAGE_KEY) || "null");
    if (!isPlainObject(parsed)) return null;
    if (!parsed.salt || !parsed.iv || !parsed.ciphertext) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearLegacyPlaintextStorage() {
  localStorage.removeItem(LEGACY_PROGRESS_STORAGE_KEY);
  localStorage.removeItem(LEGACY_SCOPE_STORAGE_KEY);
}

function clearStoredAppState() {
  localStorage.removeItem(ENCRYPTED_STORAGE_KEY);
  clearLegacyPlaintextStorage();
}

function getTestProgress(id, stepCount) {
  const current = state.progress[id] || {};
  return {
    steps: Array.from({ length: stepCount }, (_, index) => Boolean(current.steps?.[index])),
    na: Boolean(current.na),
    finished: Boolean(current.finished),
    notes: current.notes || {},
  };
}

function isCollapsed(testCase) {
  if (testCase.id in state.collapsed) return state.collapsed[testCase.id];
  return true;
}

function computeStatus(testCase) {
  const progress = getTestProgress(testCase.id, testCase.steps.length);
  const completedSteps = progress.steps.filter(Boolean).length;
  if (progress.na) return "na";
  if (progress.finished) return "finished";
  if (completedSteps > 0 || hasAnyNotes(progress.notes)) return "in-progress";
  return "untouched";
}

function hasAnyNotes(notes) {
  return Object.values(notes).some((value) => String(value || "").trim() !== "");
}

function render() {
  state.activeEvidenceField = null;
  renderAppChrome();
  renderNavigation();
  if (!state.data) {
    if (els.scopeGrid) {
      renderScope();
    }
    renderStartupError();
    return;
  }
  renderSummary();
  if (els.categoryList) {
    renderCategories();
  }
  if (els.scopeGrid) {
    renderScope();
  }
  if (els.testCaseList && els.template) {
    renderTestCases();
  }
}

function renderStartupError() {
  if (!state.security.startupError) return;
  if (els.testCaseList) {
    els.testCaseList.innerHTML = "";
    const error = document.createElement("div");
    error.className = "empty-state";
    error.textContent = `${state.security.startupError}. Check that the local server is running and that ./data/checklist-data.json is available.`;
    els.testCaseList.appendChild(error);
  }
  if (els.summary) {
    els.summary.innerHTML = "";
  }
  if (els.categoryList) {
    els.categoryList.innerHTML = "";
  }
}

function renderAppChrome() {
  const targetName = splitScopeValues(state.scope?.targetName)[0] || String(state.scope?.targetName || "").trim();
  const appName = targetName || "Application";
  if (els.appTitle) {
    els.appTitle.textContent = `${appName} Pentest`;
  }
  document.title = state.page === "scope"
    ? `${appName} Pentest Scope`
    : `${appName} Pentest Checklist`;
}

function syncDerivedScopeFields() {
  state.scope.inScope = sectionInventoryToText(state.scope.sectionInventory);
  state.scope.baseUrls = hostInventoryToText(state.scope.hostInventory);
}

function renderNavigation() {
  const scopePage = state.page === "scope";
  if (els.scopePage) {
    els.scopePage.hidden = !scopePage;
  }
  if (els.checklistPage) {
    els.checklistPage.hidden = scopePage;
  }
  if (els.navChecklist) {
    els.navChecklist.classList.toggle("active", !scopePage);
  }
  if (els.navScope) {
    els.navScope.classList.toggle("active", scopePage);
  }
  document.querySelectorAll(".checklist-sidebar-only").forEach((element) => {
    element.hidden = scopePage;
  });
}

function renderScope() {
  if (!els.scopeGrid) return;
  els.scopeGrid.innerHTML = "";
  if (els.sectionPastePanel) {
    els.sectionPastePanel.hidden = !state.sectionPasteOpen;
  }
  if (els.hostPastePanel) {
    els.hostPastePanel.hidden = !state.hostPasteOpen;
  }
  if (els.accountPastePanel) {
    els.accountPastePanel.hidden = !state.accountPasteOpen;
  }
  if (els.apiPastePanel) {
    els.apiPastePanel.hidden = !state.apiPasteOpen;
  }
  for (const [key, label, width] of SCOPE_TEMPLATE) {
    if (key === "targetName" || key === "environment") {
      els.scopeGrid.appendChild(buildScopeListField(key, label, width));
      continue;
    }
    if (SCOPE_RICH_TEXT_FIELDS.has(key)) {
      els.scopeGrid.appendChild(buildScopeMarkdownField({ key, label, width, enableImages: true }));
      continue;
    }
    const field = document.createElement("div");
    field.className = `scope-field${width ? ` ${width}` : ""}`;
    const inputId = `scope-${key}`;
    field.innerHTML = `
      <label for="${inputId}">${label}</label>
      <textarea id="${inputId}">${escapeHtml(state.scope[key] || "")}</textarea>
    `;
    const textarea = field.querySelector("textarea");
    textarea.addEventListener("input", () => {
      state.scope[key] = textarea.value;
      saveScope();
    });
    els.scopeGrid.appendChild(field);
  }
  renderSectionTable();
  renderHostTable();
  renderAccountTable();
  renderApiTable();
}

function buildScopeListField(key, label, width) {
  const field = document.createElement("div");
  field.className = `scope-field scope-list-field${width ? ` ${width}` : ""}`;
  field.innerHTML = `
    <div class="scoped-note-table-wrap">
      <table class="scoped-note-table scope-inline-list-table">
        <thead>
          <tr>
            <th>${escapeHtml(label)}</th>
            <th><button class="scoped-note-add" type="button" aria-label="Add item">+</button></th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
  `;

  const tbody = field.querySelector("tbody");
  const addButton = field.querySelector(".scoped-note-add");
  let draftRows = [];
  let pendingDraftFocusId = null;
  let suppressDraftBlur = false;
  let pendingFocusSlot = null;
  let pendingFocusShouldScroll = false;

  const readItems = () => splitScopeValues(state.scope[key]);
  const writeItems = (items) => {
    state.scope[key] = items.map((item) => String(item || "").trim()).filter(Boolean).join("\n");
    saveScope();
    renderAppChrome();
  };
  const createDraft = () => ({ id: crypto.randomUUID(), value: "" });
  const queueDraftFocus = (id) => {
    pendingDraftFocusId = id;
  };
  const focusAdjacentInput = (currentRow, direction) => {
    const slots = [
      ...readItems().map((_, index) => `saved:${index}`),
      ...draftRows.map((row) => `draft:${row.id}`),
    ];
    const currentSlot = currentRow.dataset.slot;
    const currentIndex = slots.indexOf(currentSlot);
    const nextSlot = currentIndex === -1 ? null : slots[currentIndex + direction];
    if (!nextSlot) return false;
    pendingFocusSlot = nextSlot;
    pendingFocusShouldScroll = true;
    return true;
  };
  const focusRowInput = (input, { shouldScroll = false } = {}) => {
    input.focus({ preventScroll: !shouldScroll });
    if (typeof input.setSelectionRange === "function") {
      const length = input.value.length;
      input.setSelectionRange(length, length);
    }
    if (shouldScroll) {
      input.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };
  const applyPendingFocus = () => {
    if (!pendingFocusSlot) return;
    const selector = `tr[data-slot="${CSS.escape(pendingFocusSlot)}"] .scoped-note-input`;
    const nextInput = tbody.querySelector(selector);
    if (!nextInput) return;
    const shouldScroll = pendingFocusShouldScroll;
    pendingFocusSlot = null;
    pendingFocusShouldScroll = false;
    focusRowInput(nextInput, { shouldScroll });
  };
  const addDraftRow = () => {
    const draft = createDraft();
    draftRows = [...draftRows, draft];
    queueDraftFocus(draft.id);
    renderRows();
  };
  const addDraftAfter = (afterDraftId = null) => {
    const draft = createDraft();
    if (!afterDraftId) {
      draftRows = [...draftRows, draft];
    } else {
      const index = draftRows.findIndex((row) => row.id === afterDraftId);
      if (index === -1) {
        draftRows = [...draftRows, draft];
      } else {
        draftRows = [
          ...draftRows.slice(0, index + 1),
          draft,
          ...draftRows.slice(index + 1),
        ];
      }
    }
    queueDraftFocus(draft.id);
    renderRows();
  };
  const prepareAddDraftRow = () => {
    suppressDraftBlur = true;
    queueMicrotask(() => {
      suppressDraftBlur = false;
    });
  };

  const renderRows = () => {
    const items = readItems();
    tbody.innerHTML = "";

    if (!items.length && !draftRows.length) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="2" class="scoped-note-empty"><button class="scoped-note-empty-button" type="button">Add values</button></td>`;
      const emptyAddButton = tr.querySelector(".scoped-note-empty-button");
      emptyAddButton.addEventListener("mousedown", prepareAddDraftRow);
      emptyAddButton.addEventListener("click", addDraftRow);
      tbody.appendChild(tr);
    }

    items.forEach((item, itemIndex) => {
      const tr = document.createElement("tr");
      tr.dataset.slot = `saved:${itemIndex}`;
      tr.innerHTML = `
        <td>
          <input class="scoped-note-input" type="text" value="${escapeHtml(item)}" autocomplete="off" />
        </td>
        <td class="scoped-note-actions"><button class="scoped-note-remove" type="button" aria-label="Remove">&times;</button></td>
      `;
      const input = tr.querySelector(".scoped-note-input");
      const removeButton = tr.querySelector(".scoped-note-remove");
      let rowSettled = false;
      const commitSavedInput = () => {
        if (rowSettled) return;
        const value = input.value.trim();
        rowSettled = true;
        if (!value) {
          writeItems(readItems().filter((_, index) => index !== itemIndex));
          renderRows();
          return;
        }
        const nextItems = readItems().map((entry, index) => (
          index === itemIndex ? value : entry
        ));
        writeItems(nextItems);
        renderRows();
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          commitSavedInput();
          return;
        }
        if (event.key === "ArrowUp") {
          if (!focusAdjacentInput(tr, -1)) return;
          event.preventDefault();
          event.stopPropagation();
          input.blur();
          return;
        }
        if (event.key === "ArrowDown") {
          if (!focusAdjacentInput(tr, 1)) return;
          event.preventDefault();
          event.stopPropagation();
          input.blur();
        }
      });
      input.addEventListener("blur", (event) => {
        if (rowSettled) return;
        if (tr.contains(event.relatedTarget)) return;
        commitSavedInput();
      });

      removeButton.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });
      removeButton.addEventListener("click", () => {
        rowSettled = true;
        writeItems(readItems().filter((_, index) => index !== itemIndex));
        renderRows();
      });
      tbody.appendChild(tr);
    });

    draftRows.forEach((draftRow) => {
      const tr = document.createElement("tr");
      tr.className = "scoped-note-draft-row";
      tr.dataset.slot = `draft:${draftRow.id}`;
      tr.innerHTML = `
        <td>
          <input class="scoped-note-input" type="text" value="${escapeHtml(draftRow.value)}" placeholder="Add value" autocomplete="off" />
        </td>
        <td class="scoped-note-actions"><button class="scoped-note-remove" type="button" aria-label="Discard">&times;</button></td>
      `;

      const input = tr.querySelector(".scoped-note-input");
      const removeButton = tr.querySelector(".scoped-note-remove");
      let draftSettled = false;

      const saveDraft = ({ moveToNext = false } = {}) => {
        if (draftSettled) return false;
        const value = input.value.trim();
        if (!value) return false;
        draftSettled = true;
        draftRows = draftRows.filter((row) => row.id !== draftRow.id);
        writeItems([...readItems(), value]);
        if (moveToNext) {
          const nextEmpty = draftRows.find((row) => !row.value.trim());
          if (nextEmpty) {
            queueDraftFocus(nextEmpty.id);
          } else {
            const nextDraft = createDraft();
            draftRows = [...draftRows, nextDraft];
            queueDraftFocus(nextDraft.id);
          }
        }
        renderRows();
        return true;
      };

      input.addEventListener("input", () => {
        draftRow.value = input.value;
      });

      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          if (!input.value.trim()) {
            addDraftAfter(draftRow.id);
            return;
          }
          saveDraft({ moveToNext: true });
          return;
        }
        if (event.key === "ArrowUp") {
          if (!focusAdjacentInput(tr, -1)) return;
          event.preventDefault();
          event.stopPropagation();
          input.blur();
          return;
        }
        if (event.key === "ArrowDown") {
          if (!focusAdjacentInput(tr, 1)) return;
          event.preventDefault();
          event.stopPropagation();
          input.blur();
        }
      });

      input.addEventListener("blur", (event) => {
        if (draftSettled) return;
        if (tr.contains(event.relatedTarget)) return;
        if (suppressDraftBlur) return;
        if (!input.value.trim()) {
          queueMicrotask(applyPendingFocus);
          return;
        }
        saveDraft();
      });

      removeButton.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });

      removeButton.addEventListener("click", () => {
        draftSettled = true;
        draftRows = draftRows.filter((row) => row.id !== draftRow.id);
        renderRows();
      });

      tbody.appendChild(tr);

      if (pendingDraftFocusId === draftRow.id) {
        requestAnimationFrame(() => {
          focusRowInput(input, { shouldScroll: true });
          pendingDraftFocusId = null;
        });
      }
    });

    queueMicrotask(applyPendingFocus);
  };

  addButton.addEventListener("mousedown", (event) => {
    event.preventDefault();
    prepareAddDraftRow();
  });
  addButton.addEventListener("click", addDraftRow);

  renderRows();
  return field;
}

function buildScopeMarkdownField({ key, label, width, enableImages = false }) {
  const field = document.createElement("div");
  field.className = `scope-field markdown-note-field${width ? ` ${width}` : ""}`;
  const textareaId = `scope-${key}`;
  const infoText = "Markdown supported.";
  field.innerHTML = `
    <label class="markdown-note-label" for="${textareaId}">
      <span>${label}</span>
      <span class="info-pop" tabindex="0" aria-label="${infoText}">
        i
        <span class="info-pop-card">${infoText}</span>
      </span>
    </label>
    <div class="markdown-note-surface">
      <textarea
        id="${textareaId}"
        class="markdown-note-editor"
        spellcheck="true"
        autocorrect="off"
        autocapitalize="off"
      >${escapeHtml(state.scope[key] || "")}</textarea>
      <div class="markdown-note-rendered" tabindex="0"></div>
    </div>
  `;

  const textarea = field.querySelector("textarea");
  const rendered = field.querySelector(".markdown-note-rendered");
  const surface = field.querySelector(".markdown-note-surface");

  const sync = () => {
    state.scope[key] = textarea.value;
    saveScope();
  };

  const resizeEditor = () => {
    const minimumHeight = textarea.value.trim() ? 260 : 120;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.max(minimumHeight, textarea.scrollHeight)}px`;
  };

  const openEditor = (cursorIndex = null) => {
    surface.classList.add("editing");
    resizeEditor();
    textarea.focus({ preventScroll: true });
    if (typeof cursorIndex === "number") {
      textarea.setSelectionRange(cursorIndex, cursorIndex);
    }
  };

  const openRendered = () => {
    sync();
    surface.classList.remove("editing");
  };

  const handleImageInsert = async (files) => {
    if (!enableImages) return;
    const supportedFiles = files.filter(isSupportedImageFile);
    if (!supportedFiles.length) {
      window.alert("Only PNG, JPG, WEBP, or GIF images are supported here.");
      return;
    }
    const oversizedFile = supportedFiles.find((file) => Number(file?.size || 0) > MAX_IMAGE_FILE_BYTES);
    if (oversizedFile) {
      window.alert(`Images must be 2 MB or smaller. "${oversizedFile.name || "Image"}" is too large.`);
      return;
    }

    openEditor();
    const markdownImages = [];
    for (const file of supportedFiles) {
      const dataUrl = await readFileAsDataUrl(file);
      markdownImages.push(`![${file.name || "Image"}](${dataUrl})`);
    }

    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    const joinerBefore = before && !before.endsWith("\n") ? "\n" : "";
    const joinerAfter = after && !after.startsWith("\n") ? "\n" : "";
    const insertionText = markdownImages.join("\n");
    textarea.value = `${before}${joinerBefore}${insertionText}${joinerAfter}${after}`;
    const nextCursor = before.length + joinerBefore.length + insertionText.length;
    textarea.setSelectionRange(nextCursor, nextCursor);
    resizeEditor();
    sync();
  };

  const isImageDragEvent = (event) =>
    Array.from(event.dataTransfer?.items || []).some((item) => isSupportedImageFile({
      type: item.type,
      name: item.getAsFile?.()?.name || "",
    }))
    || Array.from(event.dataTransfer?.files || []).some(isSupportedImageFile);

  const getDroppedImages = (event) =>
    Array.from(event.dataTransfer?.files || []).filter(isSupportedImageFile);

  textarea.addEventListener("input", () => {
    resizeEditor();
    sync();
    renderMarkdownEvidencePreview(rendered, textarea.value, {});
  });
  if (enableImages) {
    surface.addEventListener("dragover", (event) => {
      if (isImageDragEvent(event)) {
        event.preventDefault();
        surface.classList.add("drag-active");
      }
    });
    surface.addEventListener("dragleave", (event) => {
      if (event.currentTarget === event.target) {
        surface.classList.remove("drag-active");
      }
    });
    surface.addEventListener("drop", async (event) => {
      const files = getDroppedImages(event);
      if (!files.length) return;
      event.preventDefault();
      surface.classList.remove("drag-active");
      await handleImageInsert(files);
    });
    textarea.addEventListener("paste", async (event) => {
      const imageFiles = extractImageFilesFromPaste(event);
      if (!imageFiles.length) return;
      event.preventDefault();
      await handleImageInsert(imageFiles);
    });
    rendered.addEventListener("paste", async (event) => {
      const imageFiles = extractImageFilesFromPaste(event);
      if (!imageFiles.length) return;
      event.preventDefault();
      await handleImageInsert(imageFiles);
    });
    rendered.addEventListener("dragover", (event) => {
      if (isImageDragEvent(event)) {
        event.preventDefault();
        surface.classList.add("drag-active");
      }
    });
    rendered.addEventListener("dragleave", () => {
      surface.classList.remove("drag-active");
    });
    rendered.addEventListener("drop", async (event) => {
      const files = getDroppedImages(event);
      if (!files.length) return;
      event.preventDefault();
      surface.classList.remove("drag-active");
      await handleImageInsert(files);
    });
  }
  textarea.addEventListener("blur", openRendered);
  rendered.addEventListener("click", (event) => {
    openEditor(resolveEvidenceCursorIndex(rendered, textarea.value, event));
  });
  rendered.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openEditor();
    }
  });

  renderMarkdownEvidencePreview(rendered, state.scope[key] || "", {});
  resizeEditor();
  openRendered();

  return field;
}

function renderSectionTable() {
  const rows = Array.isArray(state.scope.sectionInventory) ? state.scope.sectionInventory : [];
  els.sectionTableBody.innerHTML = "";

  const sectionSuggestions = [...new Set(
    rows
      .map((row) => String(row.section || "").trim())
      .filter(Boolean),
  )];

  if (!rows.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="3" class="scoped-note-empty"><button class="scoped-note-empty-button" type="button">Add values</button></td>`;
    tr.querySelector(".scoped-note-empty-button").addEventListener("click", () => {
      const next = Array.isArray(state.scope.sectionInventory) ? [...state.scope.sectionInventory] : [];
      next.push({ id: crypto.randomUUID(), section: "", notes: "" });
      state.scope.sectionInventory = next;
      render();
    });
    els.sectionTableBody.appendChild(tr);
    return;
  }

  for (const row of rows) {
    const datalistId = `section-suggestions-${row.id}`;
    const otherSuggestions = sectionSuggestions.filter((value) => value !== String(row.section || "").trim());
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <input data-key="section" value="${escapeHtml(row.section || "")}" list="${datalistId}" autocomplete="off" />
        <datalist id="${datalistId}">
          ${otherSuggestions.map((value) => `<option value="${escapeHtml(value)}"></option>`).join("")}
        </datalist>
      </td>
      <td><textarea data-key="notes">${escapeHtml(row.notes || "")}</textarea></td>
      <td class="api-row-actions"><button class="scope-inline-action" type="button" aria-label="Remove section">x</button></td>
    `;

    tr.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("input", () => updateSectionRow(row.id, input.dataset.key, input.value));
    });

    tr.querySelector("button").addEventListener("click", () => {
      state.scope.sectionInventory = rows.filter((item) => item.id !== row.id);
      syncDerivedScopeFields();
      saveScope();
      render();
    });

    els.sectionTableBody.appendChild(tr);
  }
}

function updateSectionRow(id, key, value) {
  const rows = Array.isArray(state.scope.sectionInventory) ? [...state.scope.sectionInventory] : [];
  state.scope.sectionInventory = rows.map((row) => (row.id === id ? { ...row, [key]: value } : row));
  syncDerivedScopeFields();
  saveScope();
}

function importSectionTableFromPaste() {
  const raw = els.sectionPasteInput.value.trim();
  if (!raw) return;

  const parsedRows = parseSectionTable(raw);
  if (!parsedRows.length) {
    window.alert("No section rows could be parsed. Use columns for section and optional notes.");
    return;
  }

  const existing = Array.isArray(state.scope.sectionInventory) ? [...state.scope.sectionInventory] : [];
  const appended = parsedRows.map((row) => ({ id: crypto.randomUUID(), ...row }));
  state.scope.sectionInventory = [...existing, ...appended];
  syncDerivedScopeFields();
  saveScope();
  state.sectionPasteOpen = false;
  els.sectionPasteInput.value = "";
  render();
}

function renderHostTable() {
  const rows = Array.isArray(state.scope.hostInventory) ? state.scope.hostInventory : [];
  els.hostTableBody.innerHTML = "";
  const hostSuggestions = uniqueSuggestions(rows.map((row) => row.host));

  if (!rows.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="3" class="scoped-note-empty"><button class="scoped-note-empty-button" type="button">Add values</button></td>`;
    tr.querySelector(".scoped-note-empty-button").addEventListener("click", () => {
      const next = Array.isArray(state.scope.hostInventory) ? [...state.scope.hostInventory] : [];
      next.push({ id: crypto.randomUUID(), host: "", notes: "" });
      state.scope.hostInventory = next;
      render();
    });
    els.hostTableBody.appendChild(tr);
    return;
  }

  for (const row of rows) {
    const hostListId = `host-suggestions-${row.id}`;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <input data-key="host" value="${escapeHtml(row.host || "")}" list="${hostListId}" autocomplete="off" />
        ${renderSuggestionDatalist(hostListId, hostSuggestions, row.host)}
      </td>
      <td><textarea data-key="notes">${escapeHtml(row.notes || "")}</textarea></td>
      <td class="api-row-actions"><button class="scope-inline-action" type="button" aria-label="Remove host">x</button></td>
    `;

    tr.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("input", () => updateHostRow(row.id, input.dataset.key, input.value));
    });

    tr.querySelector("button").addEventListener("click", () => {
      state.scope.hostInventory = rows.filter((item) => item.id !== row.id);
      syncDerivedScopeFields();
      saveScope();
      render();
    });

    els.hostTableBody.appendChild(tr);
  }
}

function updateHostRow(id, key, value) {
  const rows = Array.isArray(state.scope.hostInventory) ? [...state.scope.hostInventory] : [];
  state.scope.hostInventory = rows.map((row) => (row.id === id ? { ...row, [key]: value } : row));
  syncDerivedScopeFields();
  saveScope();
}

function importHostTableFromPaste() {
  const raw = els.hostPasteInput.value.trim();
  if (!raw) return;

  const parsedRows = parseHostTable(raw);
  if (!parsedRows.length) {
    window.alert("No host rows could be parsed. Use columns for host and optional notes.");
    return;
  }

  const existing = Array.isArray(state.scope.hostInventory) ? [...state.scope.hostInventory] : [];
  const appended = parsedRows.map((row) => ({ id: crypto.randomUUID(), ...row }));
  state.scope.hostInventory = [...existing, ...appended];
  syncDerivedScopeFields();
  saveScope();
  state.hostPasteOpen = false;
  els.hostPasteInput.value = "";
  render();
}

function renderAccountTable() {
  const rows = Array.isArray(state.scope.accountInventory) ? state.scope.accountInventory : [];
  els.accountTableBody.innerHTML = "";
  const roleSuggestions = uniqueSuggestions(rows.map((row) => row.role));
  const identifierSuggestions = uniqueSuggestions(rows.map((row) => row.identifier));

  if (!rows.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="4" class="scoped-note-empty"><button class="scoped-note-empty-button" type="button">Add values</button></td>`;
    tr.querySelector(".scoped-note-empty-button").addEventListener("click", () => {
      const next = Array.isArray(state.scope.accountInventory) ? [...state.scope.accountInventory] : [];
      next.push({ id: crypto.randomUUID(), role: "", identifier: "", notes: "" });
      state.scope.accountInventory = next;
      render();
    });
    els.accountTableBody.appendChild(tr);
    return;
  }

  for (const row of rows) {
    const roleListId = `role-suggestions-${row.id}`;
    const identifierListId = `identifier-suggestions-${row.id}`;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <input data-key="role" value="${escapeHtml(row.role || "")}" list="${roleListId}" autocomplete="off" />
        ${renderSuggestionDatalist(roleListId, roleSuggestions, row.role)}
      </td>
      <td>
        <input data-key="identifier" value="${escapeHtml(row.identifier || "")}" list="${identifierListId}" autocomplete="off" />
        ${renderSuggestionDatalist(identifierListId, identifierSuggestions, row.identifier)}
      </td>
      <td><textarea data-key="notes">${escapeHtml(row.notes || "")}</textarea></td>
      <td class="api-row-actions"><button class="scope-inline-action" type="button" aria-label="Remove role">x</button></td>
    `;

    tr.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("input", () => updateAccountRow(row.id, input.dataset.key, input.value));
    });

    tr.querySelector("button").addEventListener("click", () => {
      state.scope.accountInventory = rows.filter((item) => item.id !== row.id);
      saveScope();
      render();
    });

    els.accountTableBody.appendChild(tr);
  }
}

function updateAccountRow(id, key, value) {
  const rows = Array.isArray(state.scope.accountInventory) ? [...state.scope.accountInventory] : [];
  state.scope.accountInventory = rows.map((row) => (row.id === id ? { ...row, [key]: value } : row));
  saveScope();
}

function importAccountTableFromPaste() {
  const raw = els.accountPasteInput.value.trim();
  if (!raw) return;

  const parsedRows = parseAccountTable(raw);
  if (!parsedRows.length) {
    window.alert("No account rows could be parsed. Use columns for role, identifier, and optional notes.");
    return;
  }

  const existing = Array.isArray(state.scope.accountInventory) ? [...state.scope.accountInventory] : [];
  const appended = parsedRows.map((row) => ({ id: crypto.randomUUID(), ...row }));
  state.scope.accountInventory = [...existing, ...appended];
  saveScope();
  state.accountPasteOpen = false;
  els.accountPasteInput.value = "";
  render();
}

function renderApiTable() {
  const rows = Array.isArray(state.scope.apiInventory) ? state.scope.apiInventory : [];
  els.apiTableBody.innerHTML = "";
  const groupSuggestions = uniqueSuggestions(rows.map((row) => row.group));
  const pathSuggestions = uniqueSuggestions(rows.map((row) => row.path));

  if (!rows.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="5" class="scoped-note-empty"><button class="scoped-note-empty-button" type="button">Add values</button></td>`;
    tr.querySelector(".scoped-note-empty-button").addEventListener("click", () => {
      const next = Array.isArray(state.scope.apiInventory) ? [...state.scope.apiInventory] : [];
      next.push({ id: crypto.randomUUID(), group: "", method: "", path: "", notes: "" });
      state.scope.apiInventory = next;
      render();
    });
    els.apiTableBody.appendChild(tr);
    return;
  }

  for (const row of rows) {
    const groupListId = `api-group-suggestions-${row.id}`;
    const pathListId = `api-path-suggestions-${row.id}`;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <input data-key="group" value="${escapeHtml(row.group || "")}" list="${groupListId}" autocomplete="off" />
        ${renderSuggestionDatalist(groupListId, groupSuggestions, row.group)}
      </td>
      <td>
        <select data-key="method">
          ${["", "GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "OTHER"]
            .map((method) => `<option value="${method}" ${row.method === method ? "selected" : ""}>${method || ""}</option>`)
            .join("")}
        </select>
      </td>
      <td>
        <input data-key="path" value="${escapeHtml(row.path || "")}" list="${pathListId}" autocomplete="off" />
        ${renderSuggestionDatalist(pathListId, pathSuggestions, row.path)}
      </td>
      <td><textarea data-key="notes">${escapeHtml(row.notes || "")}</textarea></td>
      <td class="api-row-actions"><button class="scope-inline-action" type="button" aria-label="Remove API">x</button></td>
    `;

    tr.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("input", () => updateApiRow(row.id, input.dataset.key, input.value));
    });

    tr.querySelector("button").addEventListener("click", () => {
      state.scope.apiInventory = rows.filter((item) => item.id !== row.id);
      saveScope();
      render();
    });

    els.apiTableBody.appendChild(tr);
  }
}

function updateApiRow(id, key, value) {
  const rows = Array.isArray(state.scope.apiInventory) ? [...state.scope.apiInventory] : [];
  state.scope.apiInventory = rows.map((row) => (row.id === id ? { ...row, [key]: value } : row));
  saveScope();
}

function importApiTableFromPaste() {
  const raw = els.apiPasteInput.value.trim();
  if (!raw) return;

  const parsedRows = parseApiTable(raw);
  if (!parsedRows.length) {
    window.alert("No API rows could be parsed. Use columns for group, method, path, and optional notes.");
    return;
  }

  const existing = Array.isArray(state.scope.apiInventory) ? [...state.scope.apiInventory] : [];
  const appended = parsedRows.map((row) => ({ id: crypto.randomUUID(), ...row }));
  state.scope.apiInventory = [...existing, ...appended];
  saveScope();
  state.apiPasteOpen = false;
  els.apiPasteInput.value = "";
  render();
}

function importPostmanCollection(event) {
  const [file] = event.target.files || [];
  if (!file) return;

  const name = String(file.name || "").toLowerCase();
  const type = String(file.type || "").toLowerCase();
  if (type && type !== "application/json" && !name.endsWith(".json")) {
    window.alert("Postman imports expect a .json collection file.");
    event.target.value = "";
    return;
  }
  if (Number(file.size || 0) > MAX_POSTMAN_COLLECTION_BYTES) {
    window.alert("Postman collection files must be 5 MB or smaller.");
    event.target.value = "";
    return;
  }

  file.text().then((text) => {
    try {
      const parsed = JSON.parse(text);
      const parsedRows = parsePostmanCollection(parsed);
      if (!parsedRows.length) {
        window.alert("No API requests could be parsed from that Postman collection.");
        return;
      }

      const existing = Array.isArray(state.scope.apiInventory) ? [...state.scope.apiInventory] : [];
      const appended = parsedRows.map((row) => ({ id: crypto.randomUUID(), ...row }));
      state.scope.apiInventory = [...existing, ...appended];
      saveScope();
      render();
    } catch {
      window.alert("The Postman collection could not be imported. Use an exported collection JSON file.");
    } finally {
      event.target.value = "";
    }
  }).catch(() => {
    window.alert("The Postman collection file could not be read.");
    event.target.value = "";
  });
}

function exportApiLatex() {
  const rows = Array.isArray(state.scope.apiInventory)
    ? state.scope.apiInventory
      .filter((row) => String(row?.method || "").trim() || String(row?.path || "").trim() || String(row?.notes || "").trim())
    : [];

  if (!rows.length) {
    window.alert("Add API inventory rows before downloading LaTeX.");
    return;
  }

  const tex = buildApiInventoryLatex(rows, state.scope);
  const blob = new Blob([tex], { type: "application/x-tex;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "api-inventory.tex";
  anchor.click();
  URL.revokeObjectURL(url);
}

function buildApiInventoryLatex(rows, scope = {}) {
  const bodyRows = rows.map((row) => [
    latexEscape(row.method || ""),
    latexEscape(row.path || ""),
  ].join(" & ")).map((row) => `${row}\\\\`).join("\n");

  return [
    "\\begin{withtable}{Method & Path\\\\}",
    bodyRows,
    "\\end{withtable}",
    "",
  ].join("\n");
}

function latexEscape(value) {
  return String(value || "")
    .replaceAll("\\", "\\textbackslash{}")
    .replaceAll("&", "\\&")
    .replaceAll("%", "\\%")
    .replaceAll("$", "\\$")
    .replaceAll("#", "\\#")
    .replaceAll("_", "\\_")
    .replaceAll("{", "\\{")
    .replaceAll("}", "\\}")
    .replaceAll("~", "\\textasciitilde{}")
    .replaceAll("^", "\\textasciicircum{}")
    .replace(/\r?\n/g, "\\newline{} ");
}

function parseApiTable(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  if (looksLikeMarkdownTable(lines)) {
    return parseMarkdownTable(lines);
  }

  return parseDelimitedTable(lines);
}

function parseHostTable(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  if (looksLikeMarkdownTable(lines)) {
    return parseMarkdownHostTable(lines);
  }

  return parseDelimitedHostTable(lines);
}

function parseSectionTable(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  if (looksLikeMarkdownTable(lines)) {
    return parseMarkdownSectionTable(lines);
  }

  return parseDelimitedSectionTable(lines);
}

function parseAccountTable(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  if (looksLikeMarkdownTable(lines)) {
    return parseMarkdownAccountTable(lines);
  }

  return parseDelimitedAccountTable(lines);
}

function parsePostmanCollection(collection) {
  if (!isPlainObject(collection) || !Array.isArray(collection.item)) return [];

  const rows = [];
  walkPostmanItems(collection.item, [], rows);
  return rows;
}

function walkPostmanItems(items, groups, rows) {
  for (const item of items) {
    if (!isPlainObject(item)) continue;
    const itemName = String(item.name || "").trim();
    if (Array.isArray(item.item)) {
      walkPostmanItems(item.item, itemName ? [...groups, itemName] : groups, rows);
      continue;
    }

    if (!isPlainObject(item.request)) continue;
    const method = String(item.request.method || "GET").trim().toUpperCase() || "GET";
    const path = postmanRequestPath(item.request.url);
    if (!path) continue;

    const notes = [
      itemName ? `Request: ${itemName}` : "",
      postmanDescriptionText(item.request.description),
    ].filter(Boolean).join("\n");

    rows.push({
      group: groups.join(" / "),
      method,
      path,
      notes,
    });
  }
}

function postmanRequestPath(url) {
  if (typeof url === "string") return normalizePostmanUrl(url);
  if (!isPlainObject(url)) return "";

  if (Array.isArray(url.path) && url.path.length) {
    const path = `/${url.path.map((part) => String(part || "").trim()).filter(Boolean).join("/")}`;
    const query = postmanQueryString(url.query);
    return `${path}${query}`;
  }

  return normalizePostmanUrl(url.raw || "");
}

function normalizePostmanUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  try {
    const parsed = new URL(raw);
    return `${parsed.pathname || "/"}${parsed.search || ""}`;
  } catch {
    const withoutVariableHost = raw.replace(/^\{\{[^}]+\}/, "");
    if (withoutVariableHost.startsWith("/")) return withoutVariableHost;
    const firstSlash = withoutVariableHost.indexOf("/");
    if (firstSlash >= 0) return withoutVariableHost.slice(firstSlash) || "/";
    return `/${withoutVariableHost}`;
  }
}

function postmanQueryString(query) {
  if (!Array.isArray(query)) return "";
  const parts = query
    .filter((entry) => isPlainObject(entry) && !entry.disabled && String(entry.key || "").trim())
    .map((entry) => `${encodeURIComponent(String(entry.key).trim())}=${encodeURIComponent(String(entry.value || "").trim())}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

function postmanDescriptionText(description) {
  if (typeof description === "string") return description.trim();
  if (isPlainObject(description)) return String(description.content || "").trim();
  return "";
}

function looksLikeMarkdownTable(lines) {
  return lines.some((line) => line.includes("|"));
}

function parseMarkdownTable(lines) {
  const rows = lines
    .map((line) => line.replace(/^\|/, "").replace(/\|$/, ""))
    .map((line) => line.split("|").map((cell) => cell.trim()));

  if (!rows.length) return [];

  const header = rows[0].map(normalizeHeader);
  const body = rows.slice(1).filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)));
  return mapApiRows(header, body);
}

function parseDelimitedTable(lines) {
  const rows = lines.map((line) => line.split("\t").map((cell) => cell.trim()));
  if (!rows.length) return [];

  const first = rows[0].map(normalizeHeader);
  const hasHeader = first.some((cell) => ["group", "method", "path", "notes"].includes(cell));
  const header = hasHeader ? first : ["group", "method", "path", "notes"];
  const body = hasHeader ? rows.slice(1) : rows;
  return mapApiRows(header, body);
}

function parseMarkdownHostTable(lines) {
  const rows = lines
    .map((line) => line.replace(/^\|/, "").replace(/\|$/, ""))
    .map((line) => line.split("|").map((cell) => cell.trim()));

  if (!rows.length) return [];

  const header = rows[0].map(normalizeHeader);
  const body = rows.slice(1).filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)));
  return mapHostRows(header, body);
}

function parseDelimitedHostTable(lines) {
  const rows = lines.map((line) => line.split("\t").map((cell) => cell.trim()));
  if (!rows.length) return [];

  const first = rows[0].map(normalizeHeader);
  const hasHeader = first.some((cell) => ["host", "url", "hostname", "notes"].includes(cell));
  const header = hasHeader ? first : ["host", "notes"];
  const body = hasHeader ? rows.slice(1) : rows;
  return mapHostRows(header, body);
}

function parseMarkdownSectionTable(lines) {
  const rows = lines
    .map((line) => line.replace(/^\|/, "").replace(/\|$/, ""))
    .map((line) => line.split("|").map((cell) => cell.trim()));

  if (!rows.length) return [];

  const header = rows[0].map(normalizeHeader);
  const body = rows.slice(1).filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)));
  return mapSectionRows(header, body);
}

function parseDelimitedSectionTable(lines) {
  const rows = lines.map((line) => line.split("\t").map((cell) => cell.trim()));
  if (!rows.length) return [];

  const first = rows[0].map(normalizeHeader);
  const hasHeader = first.some((cell) => ["section", "name", "area", "module", "notes"].includes(cell));
  const header = hasHeader ? first : ["section", "notes"];
  const body = hasHeader ? rows.slice(1) : rows;
  return mapSectionRows(header, body);
}

function parseMarkdownAccountTable(lines) {
  const rows = lines
    .map((line) => line.replace(/^\|/, "").replace(/\|$/, ""))
    .map((line) => line.split("|").map((cell) => cell.trim()));

  if (!rows.length) return [];

  const header = rows[0].map(normalizeHeader);
  const body = rows.slice(1).filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)));
  return mapAccountRows(header, body);
}

function parseDelimitedAccountTable(lines) {
  const rows = lines.map((line) => line.split("\t").map((cell) => cell.trim()));
  if (!rows.length) return [];

  const first = rows[0].map(normalizeHeader);
  const hasHeader = first.some((cell) => ["role", "identifier", "notes"].includes(cell));
  const header = hasHeader ? first : ["role", "identifier", "notes"];
  const body = hasHeader ? rows.slice(1) : rows;
  return mapAccountRows(header, body);
}

function mapApiRows(header, rows) {
  const groupIndex = header.indexOf("group");
  const methodIndex = header.indexOf("method");
  const pathIndex = header.indexOf("path");
  const notesIndex = header.indexOf("notes");

  if (methodIndex === -1 && pathIndex === -1) return [];

  return rows
    .map((row) => ({
      group: groupIndex >= 0 ? row[groupIndex] || "" : "",
      method: row[methodIndex] || "GET",
      path: row[pathIndex] || "",
      notes: notesIndex >= 0 ? row[notesIndex] || "" : "",
    }))
    .filter((row) => row.method || row.path || row.notes)
    .filter((row) => row.path);
}

function mapAccountRows(header, rows) {
  const roleIndex = header.indexOf("role");
  const identifierIndex = header.indexOf("identifier");
  const notesIndex = header.indexOf("notes");

  if (roleIndex === -1 && identifierIndex === -1) return [];

  return rows
    .map((row) => ({
      role: roleIndex >= 0 ? row[roleIndex] || "" : "",
      identifier: identifierIndex >= 0 ? row[identifierIndex] || "" : "",
      notes: notesIndex >= 0 ? row[notesIndex] || "" : "",
    }))
    .filter((row) => row.role || row.identifier || row.notes)
    .filter((row) => row.role || row.identifier);
}

function mapHostRows(header, rows) {
  const hostIndex = header.findIndex((cell) => ["host", "url", "hostname"].includes(cell));
  const notesIndex = header.indexOf("notes");

  if (hostIndex === -1) return [];

  return rows
    .map((row) => ({
      host: row[hostIndex] || "",
      notes: notesIndex >= 0 ? row[notesIndex] || "" : "",
    }))
    .filter((row) => row.host || row.notes)
    .filter((row) => row.host);
}

function mapSectionRows(header, rows) {
  const sectionIndex = header.findIndex((cell) => ["section", "name", "area", "module"].includes(cell));
  const notesIndex = header.indexOf("notes");

  if (sectionIndex === -1) return [];

  return rows
    .map((row) => ({
      section: row[sectionIndex] || "",
      notes: notesIndex >= 0 ? row[notesIndex] || "" : "",
    }))
    .filter((row) => row.section || row.notes)
    .filter((row) => row.section);
}

function normalizeHeader(value) {
  return value.toLowerCase().replace(/[^a-z]/g, "");
}

function renderCategories() {
  if (!els.categoryList) return;
  els.categoryList.innerHTML = "";

  const allButton = buildCategoryButton("all", "All categories", state.data.meta.totalTestCases);
  els.categoryList.appendChild(allButton);

  for (const category of state.data.categories) {
    const count = state.data.testCases.filter((item) => item.category === category).length;
    els.categoryList.appendChild(buildCategoryButton(category, category, count));
  }
}

function buildCategoryButton(value, label, count) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `category-button${state.filters.category === value ? " active" : ""}`;
  button.textContent = `${label} (${count})`;
  button.addEventListener("click", () => {
    state.filters.category = value;
    render();
  });
  return button;
}

function renderSummary() {
  if (!els.summary) return;
  const statuses = state.data.testCases.reduce(
    (acc, item) => {
      acc[computeStatus(item)] += 1;
      return acc;
    },
    { na: 0, untouched: 0, "in-progress": 0, finished: 0 },
  );
  const total = state.data.meta.totalTestCases || 0;
  const finishedPercent = total ? Math.round((statuses.finished / total) * 100) : 0;

  els.summary.innerHTML = `
    <details class="summary-progress">
      <summary>
        <div class="summary-progress-bar" aria-label="${finishedPercent}% finished">
          <span class="summary-progress-fill" style="width: ${finishedPercent}%"></span>
        </div>
      </summary>
      <div class="summary-grid">
        <div class="summary-card"><span>Untouched</span><strong>${statuses.untouched}</strong></div>
        <div class="summary-card"><span>In progress</span><strong>${statuses["in-progress"]}</strong></div>
        <div class="summary-card"><span>Finished</span><strong>${statuses.finished}</strong></div>
        <div class="summary-card"><span>N/A</span><strong>${statuses.na}</strong></div>
        <div class="summary-card"><span>Total</span><strong>${total}</strong></div>
      </div>
    </details>
  `;
}

function renderTestCases() {
  const filtered = state.data.testCases.filter(matchesFilters);
  if (els.resultsMeta) {
    els.resultsMeta.textContent = `${filtered.length} of ${state.data.meta.totalTestCases} test cases shown`;
  }

  if (!els.testCaseList) return;
  els.testCaseList.innerHTML = "";
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No test cases match the current filters.";
    els.testCaseList.appendChild(empty);
    return;
  }

  for (const testCase of filtered) {
    els.testCaseList.appendChild(renderTestCase(testCase));
  }
}

function matchesFilters(testCase) {
  const status = computeStatus(testCase);
  const haystack = [
    testCase.id,
    testCase.title,
    testCase.category,
    testCase.subcategory,
    testCase.preconditions,
    testCase.expected,
    testCase.evidence,
    ...testCase.steps.flatMap((step) => [step.label, ...step.how, ...step.tools]),
  ]
    .join(" ")
    .toLowerCase();

  if (state.filters.category !== "all" && testCase.category !== state.filters.category) return false;
  if (state.filters.priority !== "all" && testCase.priority !== state.filters.priority) return false;
  if (state.filters.status !== "all" && status !== state.filters.status) return false;
  if (state.filters.search && !haystack.includes(state.filters.search)) return false;
  return true;
}

function renderTestCase(testCase) {
  const fragment = els.template.content.cloneNode(true);
  const card = fragment.querySelector(".test-card");
  card.dataset.testCaseId = testCase.id;
  const progress = getTestProgress(testCase.id, testCase.steps.length);
  const status = computeStatus(testCase);
  const completedSteps = progress.steps.filter(Boolean).length;
  const collapsed = isCollapsed(testCase);

  fragment.querySelector("h3").textContent = testCase.title;
  fragment.querySelector(".meta-line").textContent = `${testCase.category} / ${testCase.subcategory}`;
  fragment.querySelector(".priority-pill").textContent = testCase.priority;
  fragment.querySelector(".priority-pill").classList.add(testCase.priority);
  fragment.querySelector(".status-pill").textContent = statusLabel(status);
  fragment.querySelector(".status-pill").classList.add(status);
  fragment.querySelector(".preconditions").textContent = testCase.preconditions || "None listed.";
  fragment.querySelector(".mapping").textContent = `${testCase.wstg} | ${testCase.top10}`;
  fragment.querySelector(".expected").textContent = testCase.expected || "None listed.";
  fragment.querySelector(".evidence").textContent = testCase.evidence || "None listed.";
  fragment.querySelector(".progress-label").textContent = `${completedSteps}/${testCase.steps.length}`;
  card.classList.toggle("collapsed", collapsed);

  fragment.querySelectorAll(".collapsible-toggle").forEach((toggleButton) => {
    toggleButton.setAttribute("aria-expanded", String(!collapsed));
    toggleButton.addEventListener("click", () => {
      state.collapsed[testCase.id] = !isCollapsed(testCase);
      queuePersistAppState();
      render();
    });
  });

  const referencesList = fragment.querySelector(".references");
  if (testCase.references.length) {
    for (const url of testCase.references) {
      const safeUrl = toSafeExternalUrl(url);
      if (!safeUrl) continue;
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = safeUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = safeUrl;
      li.appendChild(a);
      referencesList.appendChild(li);
    }
    if (!referencesList.children.length) {
      referencesList.innerHTML = "<li>No reference URLs listed.</li>";
    }
  } else {
    referencesList.innerHTML = "<li>No reference URLs listed.</li>";
  }

  const stepsRoot = fragment.querySelector(".steps");
  testCase.steps.forEach((step, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "step-item";
    wrapper.innerHTML = `
      <div class="step-top">
        <input id="${testCase.id}-step-${index}" type="checkbox" ${progress.steps[index] ? "checked" : ""} />
        <label class="step-label" for="${testCase.id}-step-${index}">${escapeHtml(stripStepPrefix(step.label))}</label>
      </div>
    `;

    const checkbox = wrapper.querySelector("input");
    checkbox.disabled = progress.na;
    checkbox.addEventListener("change", () => {
      const latest = getTestProgress(testCase.id, testCase.steps.length);
      latest.na = false;
      latest.steps[index] = checkbox.checked;
      if (!latest.steps.every(Boolean)) latest.finished = false;
      state.progress[testCase.id] = latest;
      if (!latest.steps.every(Boolean)) state.collapsed[testCase.id] = false;
      saveProgress();
      updateStepProgressUI(card, testCase);
    });

    wrapper.addEventListener("click", (event) => {
      if (progress.na) return;
      if (event.target.closest("input, label, a, button")) return;
      const selection = window.getSelection?.();
      if (selection && String(selection).trim()) return;
      checkbox.click();
    });

    if (step.how.length) {
      const howList = document.createElement("ul");
      howList.className = "step-help";
      step.how.forEach((item) => {
        const li = document.createElement("li");
        li.textContent = item;
        howList.appendChild(li);
      });
      wrapper.appendChild(howList);
    }

    if (step.tools.length) {
      const toolList = document.createElement("ul");
      toolList.className = "step-tools";
      step.tools.forEach((tool) => {
        const li = document.createElement("li");
        li.textContent = tool;
        toolList.appendChild(li);
      });
      wrapper.appendChild(toolList);
    }

    stepsRoot.appendChild(wrapper);
  });

  const notesRoot = fragment.querySelector(".notes-grid");
  const noteTextareas = {};

  const scopeShortcuts = buildScopeShortcuts(testCase, progress, noteTextareas, card);
  if (scopeShortcuts) {
    notesRoot.appendChild(scopeShortcuts);
  }

  for (const [key, label, width] of NOTES_TEMPLATE) {
    if (SCOPED_SELECTION_FIELDS.has(key)) {
      const { field, controller } = buildScopedSelectionField({
        testCase,
        key,
        label,
        width: "full",
        progress,
        card,
      });
      noteTextareas[key] = controller;
      notesRoot.appendChild(field);
      continue;
    }

    const { field, textarea } = buildMarkdownNoteField({
      testCase,
      key,
      label,
      width,
      card,
      enableImages: true,
      showInfo: true,
    });
    noteTextareas[key] = textarea;

    const suggestions = getScopeSuggestionsForField(key);
    if (suggestions.length) {
      const chips = document.createElement("div");
      chips.className = "suggestion-chips";
      suggestions.forEach((suggestion) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip-button";
        chip.textContent = suggestion;
        chip.addEventListener("click", () => {
          insertSuggestionIntoNote(testCase, key, suggestion, textarea, card);
        });
        chips.appendChild(chip);
      });
      field.appendChild(chips);
    }
    notesRoot.appendChild(field);
  }

  const completedButton = fragment.querySelector(".completed-button");
  const naButton = fragment.querySelector(".na-inline-toggle");
  const completionHint = fragment.querySelector(".completion-hint");
  if (naButton) {
    const toggleNa = (event) => {
      event.stopPropagation();
      preserveViewportForTestCase(testCase.id, () => {
        const latest = getTestProgress(testCase.id, testCase.steps.length);
        latest.na = !latest.na;
        if (latest.na) {
          latest.finished = false;
          state.collapsed[testCase.id] = true;
        }
        state.progress[testCase.id] = latest;
        saveProgress();
        render();
      });
    };
    naButton.addEventListener("click", toggleNa);
  }
  completedButton.disabled = progress.na || completedSteps !== testCase.steps.length;
  completedButton.textContent = progress.finished ? "Completed" : "Mark Completed";
  completedButton.classList.toggle("is-complete", progress.finished);
  completedButton.setAttribute("aria-pressed", String(progress.finished));
  completedButton.title = progress.finished ? "Mark incomplete" : "Mark completed";
  completedButton.addEventListener("click", () => {
    if (completedButton.disabled) return;
    preserveViewportForTestCase(testCase.id, () => {
      const latest = getTestProgress(testCase.id, testCase.steps.length);
      latest.finished = !latest.finished;
      state.progress[testCase.id] = latest;
      state.collapsed[testCase.id] = latest.finished;
      saveProgress();
      render();
    }, { alignCardAfterRender: !progress.finished });
  });
  completionHint.textContent =
    completedSteps === testCase.steps.length
      ? "All checklist steps complete."
      : "Finish every step before marking the test complete.";

  updateStepProgressUI(card, testCase);
  return fragment;
}

function buildScopeShortcuts(testCase, progress, noteTextareas, card) {
  const groups = [];
  const urls = hostSuggestions(state.scope);
  const accountConfig = accountSuggestions(state.scope?.accountInventory);
  const inScope = sectionSuggestions(state.scope);
  const apiInventory = Array.isArray(state.scope?.apiInventory)
    ? state.scope.apiInventory.filter((item) => item.path)
    : [];

  if (urls.length) {
    groups.push({
      title: "Hosts",
      chips: urls.map((value) => ({
        label: value,
        onClick: () => insertSuggestionIntoNote(testCase, "scopeUrl", value, noteTextareas.scopeUrl, card),
      })),
    });
  }

  if (accountConfig.values.length) {
    groups.push({
      title: accountConfig.title,
      chips: accountConfig.values.map((value) => ({
        label: value,
        onClick: () => insertSuggestionIntoNote(testCase, "scopeAccount", value, noteTextareas.scopeAccount, card),
      })),
    });
  }

  if (inScope.length) {
    groups.push({
      title: "Sections",
      chips: inScope.map((value) => ({
        label: value,
        onClick: () => insertSuggestionIntoNote(testCase, "scopeTenant", value, noteTextareas.scopeTenant, card),
      })),
    });
  }

  if (apiInventory.length) {
    groups.push({
      title: "APIs",
      type: "api-selector",
      items: apiInventory.map((api) => ({
        id: api.id,
        group: api.group || "Ungrouped",
        label: `${api.method} ${api.path}`,
        detail: api.notes || "",
        value: `${api.method} ${api.path}${api.notes ? ` - ${api.notes}` : ""}`,
      })),
    });
  }

  if (!groups.length) return null;

  const panel = document.createElement("details");
  panel.className = "scope-shortcuts full";
  panel.innerHTML = `
    <summary>
      <h5>Use scoped context</h5>
      <span class="scope-shortcuts-toggle" aria-hidden="true"></span>
    </summary>
  `;

  const body = document.createElement("div");
  body.className = "scope-shortcuts-body";

  groups.forEach((group) => {
    const wrapper = document.createElement("div");
    wrapper.className = "shortcut-group";
    const title = document.createElement("span");
    title.className = "shortcut-group-title";
    title.textContent = group.title;
    wrapper.appendChild(title);

    if (group.type === "api-selector") {
      wrapper.appendChild(buildScopedApiSelector(testCase, noteTextareas, group.items, card));
    } else {
      const chips = document.createElement("div");
      chips.className = "suggestion-chips";
      group.chips.forEach((chipData) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip-button";
        chip.textContent = chipData.label;
        chip.addEventListener("click", chipData.onClick);
        chips.appendChild(chip);
      });
      wrapper.appendChild(chips);
    }
    body.appendChild(wrapper);
  });

  panel.appendChild(body);
  return panel;
}

function buildScopedApiSelector(testCase, noteTextareas, items, card) {
  const list = document.createElement("div");
  list.className = "scoped-api-selector";
  const getController = () => noteTextareas.scopeApi;
  const groupedItems = groupApiItems(items);
  const onlyUngrouped = groupedItems.length === 1 && groupedItems[0].group === "Ungrouped";
  const openGroups = new Set(
    groupedItems
      .filter(({ group, items: groupItems }) =>
        onlyUngrouped || groupItems.some((item) => getController()?.hasSuggestion?.(item.value)))
      .map(({ group }) => group),
  );

  const renderItems = () => {
    list.innerHTML = "";
    groupedItems.forEach(({ group, items: groupItems }) => {
      const controller = getController();
      const allSelected = groupItems.every((item) => controller?.hasSuggestion?.(item.value));
      const section = document.createElement("div");
      section.className = "scoped-api-group";
      section.classList.toggle("open", openGroups.has(group));
      section.innerHTML = `
        <div class="scoped-api-group-header">
          <label class="scoped-api-group-select-all">
            <input type="checkbox" ${allSelected ? "checked" : ""} />
            <span>${escapeHtml(group)}</span>
          </label>
          <button class="scoped-api-group-meta" type="button" aria-expanded="${openGroups.has(group) ? "true" : "false"}" aria-label="Toggle ${escapeHtml(group)} endpoints">
            <small>${groupItems.length} endpoints</small>
            <span class="scoped-api-group-toggle" aria-hidden="true"></span>
          </button>
        </div>
      `;

      const selectAllLabel = section.querySelector(".scoped-api-group-select-all");
      const selectAll = selectAllLabel.querySelector("input");
      const toggleButton = section.querySelector(".scoped-api-group-meta");

      selectAllLabel.addEventListener("click", (event) => {
        event.stopPropagation();
      });

      selectAll.addEventListener("change", (event) => {
        event.stopPropagation();
        const controller = getController();
        if (!controller) return;

        if (event.target.checked) {
          controller.addSuggestions(groupItems.map((item) => item.value));
        } else {
          groupItems.forEach((item) => controller.removeSuggestion(item.value));
        }

        const latest = getTestProgress(testCase.id, testCase.steps.length);
        const next = new Set(latest.notes.selectedApis || []);
        groupItems.forEach((item) => {
          if (event.target.checked) {
            next.add(item.id);
          } else {
            next.delete(item.id);
          }
        });
        latest.notes.selectedApis = [...next];
        state.progress[testCase.id] = latest;
        saveProgress();
        updateStatusOnly(card, testCase);
        renderItems();
      });

      toggleButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (openGroups.has(group)) {
          openGroups.delete(group);
        } else {
          openGroups.add(group);
        }
        renderItems();
      });

      const body = document.createElement("div");
      body.className = "scoped-api-group-body";

      groupItems.forEach((item) => {
        const row = document.createElement("label");
        row.className = "scoped-api-option";
        const checked = controller?.hasSuggestion?.(item.value);
        row.innerHTML = `
          <input type="checkbox" ${checked ? "checked" : ""} />
          <span class="scoped-api-option-body">
            <strong>${escapeHtml(item.label)}</strong>
            ${item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ""}
          </span>
        `;

        row.querySelector("input").addEventListener("change", (event) => {
          const controller = getController();
          if (!controller) return;
          if (event.target.checked) {
            controller.addSuggestion(item.value);
          } else {
            controller.removeSuggestion(item.value);
          }

          const latest = getTestProgress(testCase.id, testCase.steps.length);
          const next = new Set(latest.notes.selectedApis || []);
          if (event.target.checked) {
            next.add(item.id);
          } else {
            next.delete(item.id);
          }
          latest.notes.selectedApis = [...next];
          state.progress[testCase.id] = latest;
          saveProgress();
          updateStatusOnly(card, testCase);
          renderItems();
        });

        body.appendChild(row);
      });

      section.appendChild(body);
      list.appendChild(section);
    });
  };

  renderItems();
  return list;
}

function groupApiItems(items) {
  const grouped = new Map();
  items.forEach((item) => {
    const key = item.group || "Ungrouped";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
  });
  return [...grouped.entries()].map(([group, groupItems]) => ({ group, items: groupItems }));
}

function buildScopedSelectionField({ testCase, key, label, width, progress, card }) {
  const field = document.createElement("div");
  field.className = `note-field${width ? ` ${width}` : ""}`;
  field.innerHTML = `
    <div class="scoped-note-header">
      <label>${label}</label>
    </div>
    <div class="scoped-note-table-wrap">
      <table class="scoped-note-table">
        <thead>
          <tr>
            <th>Tested</th>
            <th>Value</th>
            <th></th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
    <div class="scoped-note-toolbar">
      <button class="scoped-note-add" type="button" aria-label="Add item">+</button>
    </div>
  `;

  const tbody = field.querySelector("tbody");
  const addButton = field.querySelector(".scoped-note-add");
  let draftRows = [];
  let pendingDraftFocusId = null;
  let rowOrder = [];
  let pendingFocusSlot = null;
  let pendingFocusShouldScroll = false;

  const itemKey = (item) => `saved:${item.id}`;
  const draftKey = (draftRow) => `draft:${draftRow.id}`;

  const saveItems = (items) => {
    const latest = getTestProgress(testCase.id, testCase.steps.length);
    setScopedSelectionItems(latest.notes, key, items);
    state.progress[testCase.id] = latest;
    saveProgress();
    updateStatusOnly(card, testCase);
  };

  const preserveFieldViewport = (updateFn) => {
    const beforeTop = field.getBoundingClientRect().top;
    updateFn();
    requestAnimationFrame(() => {
      const afterTop = field.getBoundingClientRect().top;
      window.scrollBy(0, afterTop - beforeTop);
    });
  };

  const syncRowOrder = (items) => {
    const validKeys = new Set([
      ...items.map((item) => itemKey(item)),
      ...draftRows.map((draftRow) => draftKey(draftRow)),
    ]);
    rowOrder = rowOrder.filter((slot) => validKeys.has(slot));

    items.forEach((item) => {
      const keyForItem = itemKey(item);
      if (!rowOrder.includes(keyForItem)) rowOrder.push(keyForItem);
    });

    draftRows.forEach((draftRow) => {
      const keyForDraft = draftKey(draftRow);
      if (!rowOrder.includes(keyForDraft)) rowOrder.push(keyForDraft);
    });
  };

  const focusAdjacentInput = (currentRow, direction) => {
    const currentSlot = currentRow.dataset.slot;
    const currentIndex = rowOrder.indexOf(currentSlot);
    const nextSlot = currentIndex === -1 ? null : rowOrder[currentIndex + direction];
    if (!nextSlot) return false;
    pendingFocusSlot = nextSlot;
    pendingFocusShouldScroll = true;
    return true;
  };
  const focusRowInput = (input, { shouldScroll = false } = {}) => {
    input.focus({ preventScroll: !shouldScroll });
    if (typeof input.setSelectionRange === "function") {
      const length = input.value.length;
      input.setSelectionRange(length, length);
    }
    if (shouldScroll) {
      input.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };
  const applyPendingFocus = () => {
    if (!pendingFocusSlot) return;
    const selector = `tr[data-slot="${CSS.escape(pendingFocusSlot)}"] .scoped-note-input`;
    const nextInput = tbody.querySelector(selector);
    if (!nextInput) return;
    const shouldScroll = pendingFocusShouldScroll;
    pendingFocusSlot = null;
    pendingFocusShouldScroll = false;
    focusRowInput(nextInput, { shouldScroll });
  };

  const renderRows = () => {
    const latest = getTestProgress(testCase.id, testCase.steps.length);
    const items = getScopedSelectionItems(latest.notes, key);
    syncRowOrder(items);
    tbody.innerHTML = "";

    if (!items.length && !draftRows.length) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="3" class="scoped-note-empty"><button class="scoped-note-empty-button" type="button">Add values</button></td>`;
      const emptyState = tr.querySelector(".scoped-note-empty-button");
      emptyState.addEventListener("click", () => {
        const id = crypto.randomUUID();
        const newDraft = { id, value: "" };
        draftRows = [...draftRows, newDraft];
        rowOrder = [...rowOrder, draftKey(newDraft)];
        pendingDraftFocusId = id;
        preserveFieldViewport(() => {
          renderRows();
        });
      });
      tbody.appendChild(tr);
    }

    rowOrder.forEach((slot) => {
      if (slot.startsWith("saved:")) {
        const item = items.find((entry) => itemKey(entry) === slot);
        if (!item) return;
        const tr = document.createElement("tr");
        tr.dataset.slot = slot;
        tr.innerHTML = `
          <td><input type="checkbox" ${item.tested ? "checked" : ""} /></td>
          <td><input class="scoped-note-input" type="text" value="${escapeHtml(item.value)}" autocomplete="off" /></td>
          <td class="scoped-note-actions"><button class="scoped-note-remove" type="button" aria-label="Remove">&times;</button></td>
        `;

        const testedInput = tr.querySelector('input[type="checkbox"]');
        const textInput = tr.querySelector(".scoped-note-input");
        let rowSettled = false;
        const commitSavedItem = () => {
          if (rowSettled) return;
          rowSettled = true;
          const nextValue = textInput.value.trim();
          const nextItems = getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key)
            .filter((entry) => entry.id !== item.id);
          if (nextValue) {
            nextItems.push({ ...item, value: nextValue, tested: testedInput.checked });
            rowOrder = rowOrder.map((entry) => (entry === slot ? itemKey({ ...item, value: nextValue }) : entry));
          } else {
            rowOrder = rowOrder.filter((entry) => entry !== slot);
          }
          saveItems(nextItems);
          renderRows();
        };

        testedInput.addEventListener("change", (event) => {
          const next = getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key)
            .map((entry) => (entry.id === item.id ? { ...entry, tested: event.target.checked } : entry));
          saveItems(next);
        });

        textInput.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            commitSavedItem();
            return;
          }
          if (event.key === "ArrowUp") {
            if (!focusAdjacentInput(tr, -1)) return;
            event.preventDefault();
            event.stopPropagation();
            textInput.blur();
            return;
          }
          if (event.key === "ArrowDown") {
            if (!focusAdjacentInput(tr, 1)) return;
            event.preventDefault();
            event.stopPropagation();
            textInput.blur();
          }
        });
        textInput.addEventListener("blur", (event) => {
          if (rowSettled) return;
          if (tr.contains(event.relatedTarget)) return;
          commitSavedItem();
        });

        tr.querySelector("button").addEventListener("click", () => {
          rowSettled = true;
          rowOrder = rowOrder.filter((entry) => entry !== slot);
          const next = getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key)
            .filter((entry) => entry.id !== item.id);
          saveItems(next);
          renderRows();
        });

        tbody.appendChild(tr);
        return;
      }

      const draftRow = draftRows.find((entry) => draftKey(entry) === slot);
      if (!draftRow) return;
      const tr = document.createElement("tr");
      tr.className = "scoped-note-draft-row";
      tr.dataset.slot = slot;
      tr.innerHTML = `
        <td><input type="checkbox" disabled /></td>
        <td>
          <input class="scoped-note-input" type="text" value="${escapeHtml(draftRow.value)}" placeholder="Add value" autocomplete="off" />
        </td>
        <td class="scoped-note-actions"><button class="scoped-note-remove" type="button" aria-label="Discard">&times;</button></td>
      `;

      const input = tr.querySelector(".scoped-note-input");
      const removeButton = tr.querySelector(".scoped-note-remove");
      let draftSettled = false;
      const ensureEmptyDraftRow = (afterRowId = null) => {
        const currentSlotIndex = afterRowId
          ? rowOrder.findIndex((entry) => entry === `saved:${afterRowId}` || entry === `draft:${afterRowId}`)
          : -1;
        const nextEmptySlot = currentSlotIndex >= 0
          ? rowOrder.slice(currentSlotIndex + 1).find((entry) => entry.startsWith("draft:") && !(draftRows.find((row) => draftKey(row) === entry)?.value.trim()))
          : null;
        if (nextEmptySlot) {
          pendingDraftFocusId = nextEmptySlot.replace("draft:", "");
          renderRows();
          return;
        }
        const id = crypto.randomUUID();
        const newDraft = { id, value: "" };
        draftRows = [...draftRows, newDraft];
        rowOrder = [...rowOrder, draftKey(newDraft)];
        pendingDraftFocusId = id;
        renderRows();
      };
      const commitDraft = ({ moveToNext = false } = {}) => {
        if (draftSettled) return;
        const nextValue = input.value.trim();
        if (!nextValue) return;
        draftSettled = true;
        const savedItem = { id: draftRow.id, value: nextValue, tested: false };
        draftRows = draftRows.filter((row) => row.id !== draftRow.id);
        rowOrder = rowOrder.map((entry) => (entry === draftKey(draftRow) ? itemKey(savedItem) : entry));
        preserveFieldViewport(() => {
          const next = [...getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key), savedItem];
          saveItems(next);
          renderRows();
        });
        if (moveToNext) {
          queueMicrotask(() => ensureEmptyDraftRow(draftRow.id));
        }
      };

      input.addEventListener("input", () => {
        draftRows = draftRows.map((row) => (row.id === draftRow.id ? { ...row, value: input.value } : row));
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          if (!input.value.trim()) {
            ensureEmptyDraftRow(draftRow.id);
            return;
          }
          commitDraft({ moveToNext: true });
          return;
        }
        if (event.key === "Escape") {
          draftRows = draftRows.filter((row) => row.id !== draftRow.id);
          rowOrder = rowOrder.filter((entry) => entry !== draftKey(draftRow));
          renderRows();
          return;
        }
        if (event.key === "ArrowUp") {
          if (!focusAdjacentInput(tr, -1)) return;
          event.preventDefault();
          event.stopPropagation();
          input.blur();
          return;
        }
        if (event.key === "ArrowDown") {
          if (!focusAdjacentInput(tr, 1)) return;
          event.preventDefault();
          event.stopPropagation();
          input.blur();
        }
      });
      input.addEventListener("blur", (event) => {
        if (draftSettled) return;
        if (tr.contains(event.relatedTarget)) return;
        if (!input.value.trim()) {
          queueMicrotask(applyPendingFocus);
          return;
        }
        commitDraft();
      });
      removeButton.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });

      removeButton.addEventListener("click", () => {
        draftSettled = true;
        draftRows = draftRows.filter((row) => row.id !== draftRow.id);
        rowOrder = rowOrder.filter((entry) => entry !== draftKey(draftRow));
        preserveFieldViewport(() => {
          renderRows();
        });
      });
      tbody.appendChild(tr);
      if (pendingDraftFocusId === draftRow.id) {
        queueMicrotask(() => focusRowInput(input, { shouldScroll: true }));
        pendingDraftFocusId = null;
      }
    });

    queueMicrotask(applyPendingFocus);
  };

  addButton.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });
  addButton.addEventListener("click", () => {
    const id = crypto.randomUUID();
    const newDraft = { id, value: "" };
    draftRows = [...draftRows, newDraft];
    rowOrder = [...rowOrder, draftKey(newDraft)];
    pendingDraftFocusId = id;
    preserveFieldViewport(() => {
      renderRows();
    });
  });

  const controller = {
    addSuggestion(value) {
      const items = getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key);
      if (items.some((item) => item.value === value)) return;
      const nextItem = { id: crypto.randomUUID(), value, tested: false };
      items.push(nextItem);
      rowOrder = [...rowOrder, itemKey(nextItem)];
      saveItems(items);
      renderRows();
    },
    addSuggestions(values) {
      const items = getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key);
      const seen = new Set(items.map((item) => item.value));
      values.forEach((value) => {
        if (!seen.has(value)) {
          const nextItem = { id: crypto.randomUUID(), value, tested: false };
          items.push(nextItem);
          rowOrder = [...rowOrder, itemKey(nextItem)];
          seen.add(value);
        }
      });
      saveItems(items);
      renderRows();
    },
    removeSuggestion(value) {
      const items = getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key)
        .filter((item) => item.value !== value);
      saveItems(items);
      renderRows();
    },
    hasSuggestion(value) {
      return getScopedSelectionItems(getTestProgress(testCase.id, testCase.steps.length).notes, key)
        .some((item) => item.value === value);
    },
  };

  renderRows();
  return { field, controller };
}

function buildMarkdownNoteField({ testCase, key, label, width, card, enableImages = false, showInfo = false }) {
  const field = document.createElement("div");
  field.className = `note-field markdown-note-field${width ? ` ${width}` : ""}`;
  const textareaId = `${testCase.id}-${key}`;
  const infoText = enableImages
    ? "Markdown supported. Paste or drop screenshots into the editor to insert them at the cursor."
    : "Markdown supported.";
  const labelHtml = showInfo
    ? `
      <label class="markdown-note-label" for="${textareaId}">
        <span>${label}</span>
        <span class="info-pop" tabindex="0" aria-label="${infoText}">
          i
          <span class="info-pop-card">${infoText}</span>
        </span>
      </label>
    `
    : `<label for="${textareaId}">${label}</label>`;
  field.innerHTML = `
    ${labelHtml}
    <div class="markdown-note-surface">
      <textarea
        id="${textareaId}"
        class="markdown-note-editor"
        spellcheck="true"
        autocorrect="off"
        autocapitalize="off"
      >${escapeHtml(getTestProgress(testCase.id, testCase.steps.length).notes[key] || "")}</textarea>
      <div class="markdown-note-rendered" tabindex="0"></div>
    </div>
  `;

  const textarea = field.querySelector("textarea");
  const rendered = field.querySelector(".markdown-note-rendered");
  const surface = field.querySelector(".markdown-note-surface");

  const sync = () => {
    const latest = getTestProgress(testCase.id, testCase.steps.length);
    latest.notes[key] = textarea.value;
    state.progress[testCase.id] = latest;
    saveProgress();
    updateStatusOnly(card, testCase);
    renderMarkdownEvidencePreview(rendered, latest.notes[key], latest.notes[`${key}Assets`] || {});
  };

  const resizeEditor = () => {
    const minimumHeight = textarea.value.trim() ? 260 : 120;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.max(minimumHeight, textarea.scrollHeight)}px`;
  };

  const openEditor = (cursorIndex = null) => {
    surface.classList.add("editing");
    resizeEditor();
    textarea.focus({ preventScroll: true });
    if (typeof cursorIndex === "number") {
      textarea.setSelectionRange(cursorIndex, cursorIndex);
    }
  };

  const openRendered = () => {
    sync();
    surface.classList.remove("editing");
  };

  const handleImageInsert = async (files) => {
    if (!enableImages) return;
    if (!files.length) return;
    const supportedFiles = files.filter(isSupportedImageFile);
    if (!supportedFiles.length) {
      window.alert("Only PNG, JPG, WEBP, or GIF images are supported here.");
      return;
    }
    openEditor();
    await insertEvidenceImagesAtCursor(testCase, key, textarea, supportedFiles, rendered, card);
  };

  const activateEvidenceField = () => {
    if (!enableImages) return;
    state.activeEvidenceField = {
      testCaseId: testCase.id,
      key,
      handleImageInsert,
    };
  };

  const isImageDragEvent = (event) =>
    Array.from(event.dataTransfer?.items || []).some((item) => isSupportedImageFile({
      type: item.type,
      name: item.getAsFile?.()?.name || "",
    }))
    || Array.from(event.dataTransfer?.files || []).some(isSupportedImageFile);

  const getDroppedImages = (event) =>
    Array.from(event.dataTransfer?.files || []).filter(isSupportedImageFile);

  textarea.addEventListener("input", () => {
    resizeEditor();
    sync();
  });
  textarea.addEventListener("focus", activateEvidenceField);
  if (enableImages) {
    surface.addEventListener("dragover", (event) => {
      if (isImageDragEvent(event)) {
        event.preventDefault();
        surface.classList.add("drag-active");
      }
    });
    surface.addEventListener("dragleave", (event) => {
      if (event.currentTarget === event.target) {
        surface.classList.remove("drag-active");
      }
    });
    surface.addEventListener("drop", async (event) => {
      const files = getDroppedImages(event);
      if (!files.length) return;
      event.preventDefault();
      surface.classList.remove("drag-active");
      await handleImageInsert(files);
    });
    textarea.addEventListener("paste", async (event) => {
      const imageFiles = extractImageFilesFromPaste(event);
      if (!imageFiles.length) return;
      event.preventDefault();
      await handleImageInsert(imageFiles);
    });
    textarea.addEventListener("dragover", (event) => {
      if (isImageDragEvent(event)) {
        event.preventDefault();
        textarea.classList.add("drag-active");
        surface.classList.add("drag-active");
      }
    });
    textarea.addEventListener("dragleave", () => {
      textarea.classList.remove("drag-active");
      surface.classList.remove("drag-active");
    });
    textarea.addEventListener("drop", async (event) => {
      const files = getDroppedImages(event);
      if (!files.length) return;
      event.preventDefault();
      textarea.classList.remove("drag-active");
      surface.classList.remove("drag-active");
      await handleImageInsert(files);
    });
  }
  textarea.addEventListener("blur", openRendered);
  rendered.addEventListener("click", (event) => {
    activateEvidenceField();
    openEditor(resolveEvidenceCursorIndex(rendered, textarea.value, event));
  });
  rendered.addEventListener("focus", activateEvidenceField);
  surface.addEventListener("pointerdown", activateEvidenceField);
  if (enableImages) {
    rendered.addEventListener("paste", async (event) => {
      const imageFiles = extractImageFilesFromPaste(event);
      if (!imageFiles.length) return;
      event.preventDefault();
      await handleImageInsert(imageFiles);
    });
    rendered.addEventListener("dragover", (event) => {
      if (isImageDragEvent(event)) {
        event.preventDefault();
        surface.classList.add("drag-active");
      }
    });
    rendered.addEventListener("dragleave", () => {
      surface.classList.remove("drag-active");
    });
    rendered.addEventListener("drop", async (event) => {
      const files = getDroppedImages(event);
      if (!files.length) return;
      event.preventDefault();
      surface.classList.remove("drag-active");
      await handleImageInsert(files);
    });
  }
  rendered.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openEditor();
    }
  });

  renderMarkdownEvidencePreview(
    rendered,
    getTestProgress(testCase.id, testCase.steps.length).notes[key] || "",
    getTestProgress(testCase.id, testCase.steps.length).notes[`${key}Assets`] || {},
  );
  resizeEditor();
  openRendered();

  return { field, textarea };
}

async function insertEvidenceImagesAtCursor(testCase, key, textarea, files, rendered, card) {
  const oversizedFile = files.find((file) => Number(file?.size || 0) > MAX_IMAGE_FILE_BYTES);
  if (oversizedFile) {
    window.alert(`Images must be 2 MB or smaller. "${oversizedFile.name || "Image"}" is too large.`);
    return;
  }
  const latest = getTestProgress(testCase.id, testCase.steps.length);
  const assets = { ...(latest.notes[`${key}Assets`] || {}) };
  const insertions = [];

  for (const file of files) {
    const assetId = crypto.randomUUID();
    assets[assetId] = {
      name: file.name || `screenshot-${Object.keys(assets).length + 1}.png`,
      type: file.type || "image/png",
      dataUrl: await readFileAsDataUrl(file),
    };
    insertions.push(`![${assets[assetId].name}](attachment:${assetId})`);
  }

  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const joinerBefore = before && !before.endsWith("\n") ? "\n" : "";
  const joinerAfter = after && !after.startsWith("\n") ? "\n" : "";
  const insertionText = insertions.join("\n");
  textarea.value = `${before}${joinerBefore}${insertionText}${joinerAfter}${after}`;

  latest.notes[key] = textarea.value;
  latest.notes[`${key}Assets`] = assets;
  state.progress[testCase.id] = latest;
  saveProgress();
  updateStatusOnly(card, testCase);
  renderMarkdownEvidencePreview(rendered, latest.notes[key], assets);

  const nextCursor = before.length + joinerBefore.length + insertionText.length;
  textarea.setSelectionRange(nextCursor, nextCursor);
}

function extractImageFilesFromPaste(event) {
  const directFiles = Array.from(event.clipboardData?.files || [])
    .filter(isSupportedImageFile);
  if (directFiles.length) return directFiles;

  const items = Array.from(event.clipboardData?.items || []);
  return items
    .filter((item) => isSupportedImageFile({ type: item.type }))
    .map((item) => item.getAsFile())
    .filter(Boolean);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
}

function renderMarkdownEvidencePreview(container, markdown, assets) {
  const html = markdownToHtmlWithAttachments(markdown, assets);
  const isEmpty = !String(markdown || "").trim();
  container.classList.toggle("is-empty", isEmpty);
  container.closest(".markdown-note-surface")?.classList.toggle("is-empty", isEmpty);
  container.innerHTML = html || `<div class="markdown-note-empty">Nothing to preview yet.</div>`;
}

function resolveEvidenceCursorIndex(container, markdown, event) {
  const lineNode = event.target.closest?.("[data-line-index]");
  if (!lineNode) return markdown.length;

  const lineIndex = Number(lineNode.dataset.lineIndex);
  if (Number.isNaN(lineIndex)) return markdown.length;

  const lines = markdown.split(/\r?\n/);
  const sourceLine = lines[lineIndex] || "";
  const lineStart = lines.slice(0, lineIndex).reduce((sum, line) => sum + line.length + 1, 0);
  const cellNode = event.target.closest?.("[data-cell-index]");
  let lineOffset;

  if (event.target.closest?.(".markdown-task-box")) {
    lineOffset = getTaskCheckboxCursorOffset(sourceLine);
    return lineStart + lineOffset;
  }

  if (cellNode && cellNode.dataset.lineIndex === lineNode.dataset.lineIndex) {
    const cellIndex = Number(cellNode.dataset.cellIndex);
    const cellSource = getMarkdownTableCell(sourceLine, cellIndex);
    const visibleOffset = getClickTextOffsetWithinBlock(cellNode, event);
    const cellOffset = mapVisibleOffsetToMarkdownLine(cellSource, visibleOffset);
    lineOffset = getMarkdownTableCellStart(sourceLine, cellIndex) + cellOffset;
  } else {
    const visibleOffset = getClickTextOffsetWithinBlock(lineNode, event);
    lineOffset = mapVisibleOffsetToMarkdownLine(sourceLine, visibleOffset);
  }

  return lineStart + lineOffset;
}

function getTaskCheckboxCursorOffset(line) {
  const match = line.match(/^(\s*(?:[-*]\s+)?)\[( |x|X)\]/);
  if (match) {
    return match[1].length + 2;
  }

  const inlineMatch = line.match(/\[( |x|X)\]/);
  if (inlineMatch && typeof inlineMatch.index === "number") {
    return inlineMatch.index + 2;
  }

  return 0;
}

function getClickTextOffsetWithinBlock(block, event) {
  const doc = block.ownerDocument;
  const x = event.clientX;
  const y = event.clientY;
  let range = null;

  if (doc.caretRangeFromPoint) {
    range = doc.caretRangeFromPoint(x, y);
  } else if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos) {
      range = doc.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.setEnd(pos.offsetNode, pos.offset);
    }
  }

  if (!range || !block.contains(range.startContainer)) {
    return block.textContent?.length || 0;
  }

  const beforeRange = doc.createRange();
  beforeRange.selectNodeContents(block);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  return beforeRange.toString().length;
}

function mapVisibleOffsetToMarkdownLine(line, visibleOffset) {
  if (visibleOffset <= 0) return 0;

  let sourceIndex = 0;
  let shown = 0;

  while (sourceIndex < line.length) {
    const rest = line.slice(sourceIndex);

    if (/^!\[[^\]]*\]\(attachment:[^)]+\)/.test(rest)) {
      const match = rest.match(/^!\[([^\]]*)\]\(attachment:[^)]+\)/);
      const alt = match?.[1] || "";
      for (let i = 0; i < alt.length; i += 1) {
        if (shown >= visibleOffset) return sourceIndex;
        shown += 1;
      }
      sourceIndex += match[0].length;
      continue;
    }

    if (/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)/.test(rest)) {
      const match = rest.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)/);
      const label = match?.[1] || "";
      for (let i = 0; i < label.length; i += 1) {
        if (shown >= visibleOffset) return sourceIndex;
        shown += 1;
      }
      sourceIndex += match[0].length;
      continue;
    }

    if (/^\[( |x|X)\]\s+/.test(rest)) {
      const match = rest.match(/^\[( |x|X)\]\s+/);
      if (shown >= visibleOffset) return sourceIndex;
      shown += 1;
      sourceIndex += match[0].length;
      continue;
    }

    if (/^(\s*(?:[-*]|\d+\.)\s+|#{1,6}\s+|>\s?)/.test(rest) && shown === 0) {
      const match = rest.match(/^(\s*(?:[-*]|\d+\.)\s+|#{1,6}\s+|>\s?)/);
      sourceIndex += match[0].length;
      continue;
    }

    if (/^[*_`|]/.test(rest)) {
      sourceIndex += 1;
      continue;
    }

    shown += 1;
    sourceIndex += 1;
    if (shown >= visibleOffset) return sourceIndex;
  }

  return line.length;
}

function getMarkdownTableCell(line, cellIndex) {
  return parseMarkdownTableRow(line)[cellIndex] || "";
}

function getMarkdownTableCellStart(line, cellIndex) {
  const boundaries = [];
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === "|") boundaries.push(index);
  }

  if (!boundaries.length) return 0;

  const leadingWhitespace = line.match(/^\s*/)?.[0].length || 0;
  const hasLeadingPipe = line.slice(leadingWhitespace).startsWith("|");

  let startBoundary;
  let endBoundary;

  if (hasLeadingPipe) {
    startBoundary = boundaries[cellIndex] ?? -1;
    endBoundary = boundaries[cellIndex + 1] ?? line.length;
  } else if (cellIndex === 0) {
    startBoundary = -1;
    endBoundary = boundaries[0] ?? line.length;
  } else {
    startBoundary = boundaries[cellIndex - 1] ?? -1;
    endBoundary = boundaries[cellIndex] ?? line.length;
  }

  let start = startBoundary + 1;
  while (start < endBoundary && /\s/.test(line[start])) {
    start += 1;
  }
  return Math.max(0, start);
}

function markdownToHtmlWithAttachments(markdown, assets) {
  const lines = String(markdown || "").split(/\r?\n/);
  const parts = [];
  let listMode = null;
  let codeFence = null;
  let blockquoteLines = [];
  let paragraphLines = [];

  const closeList = () => {
    if (!listMode) return;
    parts.push(listMode === "ordered" ? "</ol>" : "</ul>");
    listMode = null;
  };

  const closeBlockquote = () => {
    if (!blockquoteLines.length) return;
    const quoteHtml = markdownToHtmlWithAttachments(blockquoteLines.join("\n"), assets);
    parts.push(`<blockquote class="markdown-quote">${quoteHtml}</blockquote>`);
    blockquoteLines = [];
  };

  const closeParagraph = () => {
    if (!paragraphLines.length) return;
    parts.push(
      `<p data-line-index="${paragraphLines[0].lineIndex}">${paragraphLines
        .map((entry) => renderInlineMarkdown(entry.text))
        .join("<br />")}</p>`,
    );
    paragraphLines = [];
  };

  const flushOpenBlocks = () => {
    closeParagraph();
    closeList();
    closeBlockquote();
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const trimmed = line.trim();

    const fenceMatch = line.match(/^```([\w-]+)?\s*$/);
    if (fenceMatch) {
      flushOpenBlocks();
      if (codeFence) {
        parts.push(renderCodeFence(codeFence));
        codeFence = null;
      } else {
        codeFence = {
          language: fenceMatch[1] || "",
          lines: [],
        };
      }
      continue;
    }

    if (codeFence) {
      codeFence.lines.push(line);
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      closeList();
      blockquoteLines.push(line.replace(/^>\s?/, ""));
      continue;
    }

    closeBlockquote();

    if (isMarkdownTableStart(lines, lineIndex)) {
      flushOpenBlocks();
      const { html, nextIndex } = renderMarkdownTable(lines, lineIndex);
      parts.push(html);
      lineIndex = nextIndex;
      continue;
    }

    if (!trimmed) {
      flushOpenBlocks();
      continue;
    }

    const imageMatch = trimmed.match(/^!\[(.*?)\]\(attachment:([^)]+)\)$/);
    if (imageMatch) {
      flushOpenBlocks();
      const [, alt, assetId] = imageMatch;
      const asset = assets?.[assetId];
      if (asset?.dataUrl) {
        parts.push(
          `<figure class="markdown-image"><img src="${asset.dataUrl}" alt="${escapeHtml(alt || asset.name || "Attachment")}" /><figcaption>${escapeHtml(asset.name || alt || "Attachment")}</figcaption></figure>`,
        );
      }
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      flushOpenBlocks();
      const level = headingMatch[1].length;
      parts.push(`<h${level + 2} class="markdown-heading" data-line-index="${lineIndex}">${renderInlineMarkdown(headingMatch[2])}</h${level + 2}>`);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushOpenBlocks();
      parts.push('<hr class="markdown-rule" />');
      continue;
    }

    const taskMatch = line.match(/^(\s*(?:[-*]\s+)?)\[( |x|X)\]\s+(.*)$/);
    if (taskMatch) {
      if (listMode !== "task") {
        closeList();
        parts.push('<ul class="markdown-task-list">');
        listMode = "task";
      }
      const checked = /[xX]/.test(taskMatch[2]);
      parts.push(
        `<li data-line-index="${lineIndex}"><label class="markdown-task-item"><span class="markdown-task-box"><input class="markdown-task-checkbox" type="checkbox" ${checked ? "checked" : ""} disabled /></span><span>${renderInlineMarkdown(taskMatch[3])}</span></label></li>`,
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      if (listMode !== "bullet") {
        closeList();
        parts.push("<ul class=\"markdown-list\">");
        listMode = "bullet";
      }
      parts.push(`<li data-line-index="${lineIndex}">${renderInlineMarkdown(trimmed.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      if (listMode !== "ordered") {
        closeList();
        parts.push('<ol class="markdown-ordered-list">');
        listMode = "ordered";
      }
      parts.push(`<li data-line-index="${lineIndex}">${renderInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ""))}</li>`);
      continue;
    }

    closeList();
    closeBlockquote();
    paragraphLines.push({ lineIndex, text: trimmed });
  }

  flushOpenBlocks();
  if (codeFence) {
    parts.push(renderCodeFence(codeFence));
  }
  return parts.join("");
}

function isMarkdownTableStart(lines, index) {
  if (index + 1 >= lines.length) return false;
  const header = lines[index].trim();
  const divider = lines[index + 1].trim();
  return header.includes("|") && /^[:|\-\s]+$/.test(divider) && divider.includes("-");
}

function renderMarkdownTable(lines, startIndex) {
  const headerCells = parseMarkdownTableRow(lines[startIndex]);
  const rows = [];
  let cursor = startIndex + 2;

  while (cursor < lines.length) {
    const candidate = lines[cursor].trim();
    if (!candidate || !candidate.includes("|")) break;
    rows.push(parseMarkdownTableRow(lines[cursor]));
    cursor += 1;
  }

  const headerHtml = headerCells
    .map((cell, index) => `<th data-line-index="${startIndex}" data-cell-index="${index}">${renderInlineMarkdown(cell)}</th>`)
    .join("");
  const bodyHtml = rows
    .map((row, rowOffset) => `<tr>${headerCells.map((_, index) => `<td data-line-index="${startIndex + 2 + rowOffset}" data-cell-index="${index}">${renderInlineMarkdown(row[index] || "")}</td>`).join("")}</tr>`)
    .join("");

  return {
    html: `<div class="markdown-table-wrap"><table class="markdown-table"><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
    nextIndex: cursor - 1,
  };
}

function parseMarkdownTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function renderCodeFence(codeFence) {
  const label = codeFence.language
    ? `<div class="markdown-code-label">${escapeHtml(codeFence.language)}</div>`
    : "";
  return `<div class="markdown-code-block">${label}<pre><code>${escapeHtml(codeFence.lines.join("\n"))}</code></pre></div>`;
}

function renderInlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/\[( |x|X)\]\s+([^\n<]+)/g, (_, mark, body) => {
    const checked = /[xX]/.test(mark);
    return `<span class="markdown-inline-task"><span class="markdown-task-box"><input type="checkbox" ${checked ? "checked" : ""} disabled /></span><span>${body}</span></span>`;
  });
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return html;
}

function getScopedSelectionItems(notes, key) {
  const stored = notes?.[`${key}Items`];
  if (Array.isArray(stored)) {
    return stored
      .map((item) => ({
        id: String(item?.id || crypto.randomUUID()),
        value: String(item?.value || "").trim(),
        tested: Boolean(item?.tested),
      }))
      .filter((item) => item.value);
  }

  return String(notes?.[key] || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((value) => ({ id: crypto.randomUUID(), value, tested: false }));
}

function setScopedSelectionItems(notes, key, items) {
  const cleaned = items
    .map((item) => ({
      id: String(item?.id || crypto.randomUUID()),
      value: String(item?.value || "").trim(),
      tested: Boolean(item?.tested),
    }))
    .filter((item) => item.value);
  notes[`${key}Items`] = cleaned;
  notes[key] = cleaned.map((item) => item.value).join("\n");
}

function updateStatusOnly(card, testCase) {
  const status = computeStatus(testCase);
  card.classList.remove("na", "untouched", "in-progress", "finished");
  card.classList.add(status);
  const pill = card.querySelector(".status-pill");
  pill.textContent = statusLabel(status);
  pill.className = `status-pill ${status}`;
}

function updateStepProgressUI(card, testCase) {
  const progress = getTestProgress(testCase.id, testCase.steps.length);
  const completedSteps = progress.steps.filter(Boolean).length;

  const progressLabel = card.querySelector(".progress-label");
  if (progressLabel) {
    progressLabel.textContent = `${completedSteps}/${testCase.steps.length}`;
  }

  const completedButton = card.querySelector(".completed-button");
  const naButton = card.querySelector(".na-inline-toggle");
  const completionHint = card.querySelector(".completion-hint");
  const stepCheckboxes = card.querySelectorAll(".step-top input[type='checkbox']");
  stepCheckboxes.forEach((checkbox) => {
    checkbox.disabled = progress.na;
  });
  if (naButton) {
    naButton.classList.toggle("is-na", progress.na);
  }
  if (completedButton) {
    completedButton.disabled = progress.na || completedSteps !== testCase.steps.length;
    completedButton.textContent = progress.finished ? "Completed" : "Mark Completed";
    completedButton.classList.toggle("is-complete", progress.finished);
    completedButton.setAttribute("aria-pressed", String(progress.finished));
    completedButton.title = progress.finished ? "Mark incomplete" : "Mark completed";
  }
  if (completionHint) {
    if (progress.na) {
      completionHint.textContent = "Marked not applicable.";
    } else {
      completionHint.textContent =
        completedSteps === testCase.steps.length
          ? "All checklist steps complete."
          : "Finish every step before marking the test complete.";
    }
  }

  updateStatusOnly(card, testCase);
}

function statusLabel(status) {
  if (status === "na") return "N/A";
  if (status === "finished") return "Finished";
  if (status === "in-progress") return "In progress";
  return "Untouched";
}

function getScopeSuggestionsForField(fieldKey) {
  const scope = state.scope || {};
  if (fieldKey === "scopeUrl") return hostSuggestions(scope);
  if (fieldKey === "scopeAccount") return accountSuggestions(scope.accountInventory).values;
  if (fieldKey === "scopeTenant") return sectionSuggestions(scope);
  return [];
}

function hostSuggestions(scope) {
  const inventoryHosts = Array.isArray(scope?.hostInventory)
    ? scope.hostInventory.map((item) => String(item?.host || "").trim()).filter(Boolean)
    : [];
  return inventoryHosts.length ? inventoryHosts : splitScopeValues(scope?.baseUrls);
}

function sectionSuggestions(scope) {
  const inventorySections = Array.isArray(scope?.sectionInventory)
    ? scope.sectionInventory.map((item) => String(item?.section || "").trim()).filter(Boolean)
    : [];
  return inventorySections.length ? inventorySections : splitScopeValues(scope?.inScope);
}

function uniqueSuggestions(values, excludeValue = "") {
  const exclude = String(excludeValue || "").trim();
  return [...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => String(value || "").trim())
      .filter(Boolean),
  )].filter((value) => value !== exclude);
}

function renderSuggestionDatalist(id, values, excludeValue = "") {
  const suggestions = uniqueSuggestions(values, excludeValue);
  if (!suggestions.length) return "";
  return `
    <datalist id="${id}">
      ${suggestions.map((value) => `<option value="${escapeHtml(value)}"></option>`).join("")}
    </datalist>
  `;
}

function splitScopeValues(value) {
  return String(value || "")
    .split(/\r?\n|,/)
    .map((item) => item.replace(/^-+/, "").trim())
    .filter(Boolean);
}

function hostInventoryToText(hostInventory) {
  return (Array.isArray(hostInventory) ? hostInventory : [])
    .map((item) => String(item?.host || "").trim())
    .filter(Boolean)
    .join("\n");
}

function sectionInventoryToText(sectionInventory) {
  return (Array.isArray(sectionInventory) ? sectionInventory : [])
    .map((item) => String(item?.section || "").trim())
    .filter(Boolean)
    .join("\n");
}

function stripStepPrefix(value) {
  return String(value || "").replace(/^\s*\d+[\).:-]\s+/, "").trim();
}

function accountSuggestions(rows) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const roleValues = [...new Set(
    safeRows
      .map((row) => String(row.role || "").trim())
      .filter(Boolean),
  )];

  if (roleValues.length) {
    return {
      title: "Roles",
      values: roleValues,
    };
  }

  const accountValues = [...new Set(
    safeRows
      .map((row) => String(row.identifier || "").trim())
      .filter(Boolean),
  )];

  return {
    title: "Accounts",
    values: accountValues,
  };
}

function appendSuggestion(current, suggestion) {
  const lines = current
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (lines.includes(suggestion)) return current;
  return `${current}\n${suggestion}`;
}

function insertSuggestionIntoNote(testCase, key, suggestion, textarea, card) {
  if (textarea && typeof textarea.addSuggestion === "function") {
    textarea.addSuggestion(suggestion);
    return;
  }
  if (!textarea) return;
  const current = textarea.value.trim();
  const nextValue = current ? appendSuggestion(current, suggestion) : suggestion;
  textarea.value = nextValue;
  const latest = getTestProgress(testCase.id, testCase.steps.length);
  latest.notes[key] = nextValue;
  state.progress[testCase.id] = latest;
  saveProgress();
  updateStatusOnly(card, testCase);
}

function preserveViewportForTestCase(testCaseId, updateFn, options = {}) {
  const currentCard = document.querySelector(`[data-test-case-id="${testCaseId}"]`);
  const beforeTop = currentCard?.getBoundingClientRect().top ?? null;
  updateFn();
  requestAnimationFrame(() => {
    const updatedCard = document.querySelector(`[data-test-case-id="${testCaseId}"]`);
    if (!updatedCard) return;
    if (options.alignCardAfterRender) {
      const targetTop = 96;
      const currentTop = updatedCard.getBoundingClientRect().top;
      window.scrollBy({ top: currentTop - targetTop, left: 0, behavior: "auto" });
      return;
    }
    if (beforeTop === null) return;
    const afterTop = updatedCard.getBoundingClientRect().top;
    window.scrollBy({ top: afterTop - beforeTop, left: 0, behavior: "auto" });
  });
}

async function exportProgress() {
  if (state.security.status !== "unlocked" || !state.security.passphrase) {
    window.alert("Unlock the checklist before exporting.");
    return;
  }
  const encrypted = await encryptStoredState(getSerializableAppState(), state.security.passphrase);
  const blob = new Blob([JSON.stringify(encrypted, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "pentest-checklist-encrypted.json";
  anchor.click();
  URL.revokeObjectURL(url);
}

function isSupportedImageFile(file) {
  const type = String(file?.type || "").toLowerCase();
  const name = String(file?.name || "").toLowerCase();
  return ACCEPTED_IMAGE_TYPES.has(type)
    || ACCEPTED_IMAGE_EXTENSIONS.some((extension) => name.endsWith(extension));
}
