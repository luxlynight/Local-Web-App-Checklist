const {
  ENCRYPTED_STORAGE_KEY,
  ENCRYPTED_STORAGE_VERSION,
  LEGACY_PROGRESS_STORAGE_KEY,
  LEGACY_SCOPE_STORAGE_KEY,
  PENDING_IMPORT_STORAGE_KEY,
  SESSION_PASSPHRASE_KEY,
  decryptStoredState,
  encryptStoredState,
  isPlainObject,
  mergeScopeWithDefaults,
  normalizeProgressStore,
} = window.AppCore;

const ACCEPTED_IMPORT_FILE_TYPES = new Set(["application/json"]);
const ACCEPTED_IMPORT_FILE_EXTENSIONS = [".json"];
const MAX_IMPORT_BYTES = 1024 * 1024 * 2;

const els = {
  title: document.querySelector("#security-title"),
  description: document.querySelector("#security-description"),
  chooseImportBundle: document.querySelector("#choose-import-bundle"),
  importBundle: document.querySelector("#import-bundle"),
  form: document.querySelector("#security-form"),
  passphraseRow: document.querySelector("#security-passphrase-row"),
  passphrase: document.querySelector("#security-passphrase"),
  confirmRow: document.querySelector("#security-confirm-row"),
  confirm: document.querySelector("#security-confirm-passphrase"),
  message: document.querySelector("#security-message"),
  submit: document.querySelector("#security-submit"),
};

const state = {
  mode: "setup",
  message: "",
  encryptedRecord: null,
  pendingImportRecord: null,
  hasLegacyData: false,
};

bootstrap();

function bootstrap() {
  state.pendingImportRecord = loadPendingImportRecord();
  state.encryptedRecord = state.pendingImportRecord || loadEncryptedRecord();
  state.hasLegacyData = hasLegacyPlaintextData();
  state.mode = state.encryptedRecord ? "unlock" : "setup";
  bindEvents();
  render();
}

function getNextPage() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next === "scope.html") return "./scope.html";
  if (next === "checklist.html") return "./checklist.html";
  return null;
}

function hasMeaningfulScopeData(scope) {
  const safeScope = mergeScopeWithDefaults(scope || {});
  return Boolean(
    String(safeScope.targetName || "").trim()
    || String(safeScope.environment || "").trim()
    || String(safeScope.outOfScope || "").trim()
    || String(safeScope.constraints || "").trim()
    || String(safeScope.notes || "").trim()
    || safeScope.sectionInventory.length
    || safeScope.hostInventory.length
    || safeScope.accountInventory.length
    || safeScope.apiInventory.length
  );
}

function resolveDefaultAppPage(scope) {
  return hasMeaningfulScopeData(scope) ? "./checklist.html" : "./scope.html";
}

function bindEvents() {
  els.form.addEventListener("submit", handleSubmit);
  if (els.chooseImportBundle && els.importBundle) {
    els.chooseImportBundle.addEventListener("click", () => {
      els.importBundle.click();
    });
    els.importBundle.addEventListener("change", importEncryptedBundle);
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  const passphrase = els.passphrase.value;
  if (!passphrase) {
    setMessage("Enter a passphrase first.");
    return;
  }

  if (state.mode === "setup") {
    if (passphrase !== els.confirm.value) {
      setMessage("Passphrases do not match.");
      return;
    }
    const pendingLegacyProgress = loadLegacyProgress();
    const pendingLegacyScope = loadLegacyRawScope();
    const bundle = {
      version: ENCRYPTED_STORAGE_VERSION,
      progress: normalizeProgressStore(pendingLegacyProgress),
      collapsed: {},
      scope: mergeScopeWithDefaults(pendingLegacyScope || {}),
    };
    const encrypted = await encryptStoredState(bundle, passphrase);
    localStorage.setItem(ENCRYPTED_STORAGE_KEY, JSON.stringify(encrypted));
    clearLegacyPlaintextStorage();
    sessionStorage.setItem(SESSION_PASSPHRASE_KEY, passphrase);
    sessionStorage.removeItem(PENDING_IMPORT_STORAGE_KEY);
    window.location.href = getNextPage() || resolveDefaultAppPage(bundle.scope);
    return;
  }

  try {
    const decrypted = await decryptStoredState(state.encryptedRecord, passphrase);
    if (state.pendingImportRecord) {
      localStorage.setItem(ENCRYPTED_STORAGE_KEY, JSON.stringify(state.pendingImportRecord));
      sessionStorage.removeItem(PENDING_IMPORT_STORAGE_KEY);
      state.pendingImportRecord = null;
    }
    clearLegacyPlaintextStorage();
    sessionStorage.setItem(SESSION_PASSPHRASE_KEY, passphrase);
    if (!decrypted) {
      throw new Error("decrypt failed");
    }
    window.location.href = getNextPage() || resolveDefaultAppPage(decrypted.scope);
  } catch {
    setMessage("Unable to unlock with that passphrase.");
  }
}

function render() {
  els.passphraseRow.hidden = false;
  els.confirmRow.hidden = state.mode !== "setup";
  els.title.textContent = state.mode === "setup" ? "Set up protected storage" : "Unlock checklist";
  els.description.textContent = state.mode === "setup"
    ? (state.hasLegacyData
        ? "Set a passphrase to encrypt your existing local checklist data before continuing."
        : "Set a passphrase to keep checklist notes and evidence encrypted on this machine.")
    : (state.pendingImportRecord
        ? "Enter the passphrase for the imported encrypted checklist bundle to verify it before opening the app."
        : "Enter your passphrase to unlock the locally encrypted checklist data.");
  els.submit.textContent = state.mode === "setup" ? "Save Passphrase" : "Unlock";
  els.message.hidden = !state.message;
  els.message.textContent = state.message || "";
  queueMicrotask(() => {
    els.passphrase.focus({ preventScroll: true });
  });
}

function importEncryptedBundle(event) {
  const [file] = event.target.files || [];
  if (!file) return;
  if (!isSupportedImportFile(file)) {
    window.alert("Import expects an encrypted checklist JSON file.");
    event.target.value = "";
    return;
  }
  if (Number(file.size || 0) > MAX_IMPORT_BYTES) {
    window.alert("Import files must be 2 MB or smaller.");
    event.target.value = "";
    return;
  }
  file.text().then((text) => {
    try {
      const parsed = JSON.parse(text);
      if (!isEncryptedRecord(parsed)) {
        throw new Error("invalid encrypted file");
      }
      sessionStorage.setItem(PENDING_IMPORT_STORAGE_KEY, JSON.stringify(parsed));
      state.pendingImportRecord = parsed;
      state.encryptedRecord = parsed;
      state.mode = "unlock";
      state.message = "Imported encrypted checklist bundle. Enter its passphrase to unlock it.";
      els.passphrase.value = "";
      els.confirm.value = "";
      render();
    } catch {
      window.alert("Import expects an encrypted checklist JSON file.");
    } finally {
      event.target.value = "";
    }
  }).catch(() => {
    window.alert("The import file could not be read.");
    event.target.value = "";
  });
}

function setMessage(message) {
  state.message = message;
  render();
}

function loadEncryptedRecord() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ENCRYPTED_STORAGE_KEY) || "null");
    return isEncryptedRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function loadPendingImportRecord() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(PENDING_IMPORT_STORAGE_KEY) || "null");
    return isEncryptedRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isEncryptedRecord(value) {
  return Boolean(value)
    && typeof value === "object"
    && !Array.isArray(value)
    && value.salt
    && value.iv
    && value.ciphertext;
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

function hasLegacyPlaintextData() {
  return Boolean(
    localStorage.getItem(LEGACY_PROGRESS_STORAGE_KEY)
    || localStorage.getItem(LEGACY_SCOPE_STORAGE_KEY),
  );
}

function isSupportedImportFile(file) {
  const name = String(file?.name || "").toLowerCase();
  const type = String(file?.type || "").toLowerCase();
  return ACCEPTED_IMPORT_FILE_TYPES.has(type)
    || ACCEPTED_IMPORT_FILE_EXTENSIONS.some((extension) => name.endsWith(extension));
}

function clearLegacyPlaintextStorage() {
  localStorage.removeItem(LEGACY_PROGRESS_STORAGE_KEY);
  localStorage.removeItem(LEGACY_SCOPE_STORAGE_KEY);
}
