(function defineAppCore(global) {
  const ENCRYPTED_STORAGE_KEY = "pentest-checklist-store-v2";
  const LEGACY_PROGRESS_STORAGE_KEY = "pentest-checklist-progress-v1";
  const LEGACY_SCOPE_STORAGE_KEY = "pentest-checklist-scope-v1";
  const SESSION_PASSPHRASE_KEY = "pentest-checklist-session-passphrase-v1";
  const PENDING_IMPORT_STORAGE_KEY = "pentest-checklist-pending-import-v1";
  const ACCEPTED_IMAGE_DATA_URL_PREFIXES = [
    "data:image/png;",
    "data:image/jpeg;",
    "data:image/webp;",
    "data:image/gif;",
  ];
  const PBKDF2_ITERATIONS = 250000;
  const ENCRYPTED_STORAGE_VERSION = 1;

  const DEFAULT_SCOPE = {
    targetName: "",
    environment: "",
    baseUrls: "",
    inScope: "",
    outOfScope: "",
    constraints: "",
    notes: "",
    sectionInventory: [],
    hostInventory: [],
    accountInventory: [],
    apiInventory: [],
  };

  const LEGACY_SCOPE_SEED = {
    targetName: "Acme Demo Shop",
    environment: "Local demo environment",
    baseUrls: "https://demo.acme.test\nhttps://api.demo.acme.test",
    inScope: "Customer storefront\nAuthenticated user account area\nPublic and authenticated JSON API",
    outOfScope: "Payment processor sandbox\nThird-party analytics dashboards\nCorporate SSO tenant",
    constraints: "Benign sample data only\nNo destructive actions outside the demo dataset\nRate-limit testing kept intentionally light",
    notes: "This is seeded placeholder scope data for local UI testing. Replace it before using the app for real engagements.",
  };

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function toSafeExternalUrl(value) {
    try {
      const parsed = new URL(String(value || "").trim());
      return parsed.protocol === "http:" || parsed.protocol === "https:"
        ? parsed.toString()
        : "";
    } catch {
      return "";
    }
  }

  function isSafeImageDataUrl(value) {
    const normalized = String(value || "").trim().toLowerCase();
    return ACCEPTED_IMAGE_DATA_URL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  }

  function normalizeEvidenceAssets(assets) {
    if (!isPlainObject(assets)) return {};
    return Object.fromEntries(
      Object.entries(assets)
        .map(([id, asset]) => [
          String(id || crypto.randomUUID()),
          {
            name: String(asset?.name || "").trim(),
            dataUrl: String(asset?.dataUrl || "").trim(),
          },
        ])
        .filter(([, asset]) => asset.dataUrl && isSafeImageDataUrl(asset.dataUrl)),
    );
  }

  function normalizeNotes(notes) {
    if (!isPlainObject(notes)) return {};
    const normalized = {};
    for (const [key, value] of Object.entries(notes)) {
      if (key.endsWith("Items")) {
        normalized[key] = Array.isArray(value)
          ? value
            .map((item) => ({
              id: String(item?.id || crypto.randomUUID()),
              value: String(item?.value || "").trim(),
              tested: Boolean(item?.tested),
            }))
            .filter((item) => item.value)
          : [];
        continue;
      }
      if (key.endsWith("Assets")) {
        normalized[key] = normalizeEvidenceAssets(value);
        continue;
      }
      if (key === "selectedApis") {
        normalized[key] = Array.isArray(value)
          ? [...new Set(value.map((entry) => String(entry || "").trim()).filter(Boolean))]
          : [];
        continue;
      }
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        normalized[key] = String(value);
      }
    }
    return normalized;
  }

  function normalizeProgressStore(progress) {
    if (!isPlainObject(progress)) return {};
    return Object.fromEntries(
      Object.entries(progress)
        .filter(([id]) => String(id || "").trim())
        .map(([id, entry]) => [
          String(id),
          {
            steps: Array.isArray(entry?.steps) ? entry.steps.map(Boolean) : [],
            na: Boolean(entry?.na),
            finished: Boolean(entry?.finished),
            notes: normalizeNotes(entry?.notes),
          },
        ]),
    );
  }

  function normalizeCollapsedState(collapsed) {
    if (!isPlainObject(collapsed)) return {};
    return Object.fromEntries(
      Object.entries(collapsed)
        .filter(([id]) => String(id || "").trim())
        .map(([id, value]) => [String(id), Boolean(value)]),
    );
  }

  function mergeScopeWithDefaults(scope) {
    const merged = structuredClone(DEFAULT_SCOPE);
    const clean = stripLegacySeedScope(scope || {});
    const fallbackSections = splitScopeValues(clean?.inScope);
    const fallbackHosts = splitScopeValues(clean?.baseUrls);
    for (const [key, value] of Object.entries(clean)) {
      if (key === "sectionInventory") {
        merged.sectionInventory = Array.isArray(value) && value.length
          ? value.filter(isMeaningfulSectionRow)
          : (fallbackSections.length
              ? fallbackSections.map((section, index) => ({
                  id: `migrated-section-${index}`,
                  section,
                  notes: "",
                }))
              : []);
        continue;
      }
      if (key === "hostInventory") {
        merged.hostInventory = Array.isArray(value) && value.length
          ? value.filter(isMeaningfulHostRow)
          : (fallbackHosts.length
              ? fallbackHosts.map((host, index) => ({
                  id: `migrated-host-${index}`,
                  host,
                  notes: "",
                }))
              : []);
        continue;
      }
      if (key === "accountInventory") {
        merged.accountInventory = Array.isArray(value) && value.length
          ? value.filter(isMeaningfulAccountRow)
          : [];
        continue;
      }
      if (key === "apiInventory") {
        merged.apiInventory = Array.isArray(value) && value.length
          ? value.filter(isMeaningfulApiRow)
          : [];
        continue;
      }
      if (typeof value === "string" && value.trim()) {
        merged[key] = value;
        continue;
      }
      if (value && typeof value !== "string") {
        merged[key] = value;
      }
    }
    if (!Array.isArray(clean?.sectionInventory) || !clean.sectionInventory.length) {
      merged.sectionInventory = fallbackSections.length
        ? fallbackSections.map((section, index) => ({
            id: `migrated-section-${index}`,
            section,
            notes: "",
          }))
        : [];
    }
    if (!Array.isArray(clean?.hostInventory) || !clean.hostInventory.length) {
      merged.hostInventory = fallbackHosts.length
        ? fallbackHosts.map((host, index) => ({
            id: `migrated-host-${index}`,
            host,
            notes: "",
          }))
        : [];
    }
    merged.inScope = sectionInventoryToText(merged.sectionInventory);
    merged.baseUrls = hostInventoryToText(merged.hostInventory);
    return merged;
  }

  function stripLegacySeedScope(scope) {
    const next = structuredClone(scope || {});
    for (const [key, value] of Object.entries(LEGACY_SCOPE_SEED)) {
      if (String(next[key] || "").trim() === value) {
        next[key] = "";
      }
    }
    if (Array.isArray(next.sectionInventory)) {
      next.sectionInventory = next.sectionInventory.filter((item) => !String(item?.id || "").startsWith("seed-"));
    }
    if (Array.isArray(next.hostInventory)) {
      next.hostInventory = next.hostInventory.filter((item) => !String(item?.id || "").startsWith("seed-"));
    }
    if (Array.isArray(next.accountInventory)) {
      next.accountInventory = next.accountInventory.filter((item) => !String(item?.id || "").startsWith("seed-"));
    }
    if (Array.isArray(next.apiInventory)) {
      next.apiInventory = next.apiInventory.filter((item) => !String(item?.id || "").startsWith("seed-"));
    }
    return next;
  }

  function isMeaningfulAccountRow(row) {
    return Boolean(String(row?.role || "").trim() || String(row?.identifier || "").trim() || String(row?.notes || "").trim());
  }

  function isMeaningfulHostRow(row) {
    return Boolean(String(row?.host || "").trim() || String(row?.notes || "").trim());
  }

  function isMeaningfulSectionRow(row) {
    return Boolean(String(row?.section || "").trim() || String(row?.notes || "").trim());
  }

  function isMeaningfulApiRow(row) {
    return Boolean(String(row?.path || "").trim() || String(row?.notes || "").trim());
  }

  function splitScopeValues(value) {
    return String(value || "")
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  function hostInventoryToText(hostInventory) {
    return Array.isArray(hostInventory)
      ? hostInventory.map((row) => String(row?.host || "").trim()).filter(Boolean).join("\n")
      : "";
  }

  function sectionInventoryToText(sectionInventory) {
    return Array.isArray(sectionInventory)
      ? sectionInventory.map((row) => String(row?.section || "").trim()).filter(Boolean).join("\n")
      : "";
  }

  function encodeBase64(bytes) {
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  }

  function decodeBase64(value) {
    const binary = atob(value);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }

  async function deriveEncryptionKey(passphrase, saltBytes) {
    const baseKey = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(passphrase),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: saltBytes,
        iterations: PBKDF2_ITERATIONS,
        hash: "SHA-256",
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  async function encryptStoredState(bundle, passphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveEncryptionKey(passphrase, salt);
    const plaintext = new TextEncoder().encode(JSON.stringify(bundle));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
    return {
      version: ENCRYPTED_STORAGE_VERSION,
      salt: encodeBase64(salt),
      iv: encodeBase64(iv),
      ciphertext: encodeBase64(new Uint8Array(ciphertext)),
      updatedAt: new Date().toISOString(),
    };
  }

  async function decryptStoredState(record, passphrase) {
    const salt = decodeBase64(record.salt);
    const iv = decodeBase64(record.iv);
    const ciphertext = decodeBase64(record.ciphertext);
    const key = await deriveEncryptionKey(passphrase, salt);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    const parsed = JSON.parse(new TextDecoder().decode(plaintext));
    return {
      progress: normalizeProgressStore(parsed?.progress),
      collapsed: normalizeCollapsedState(parsed?.collapsed),
      scope: mergeScopeWithDefaults(parsed?.scope || {}),
    };
  }

  async function shutdownApp() {
    const confirmed = window.confirm("Stop the local checklist server?");
    if (!confirmed) return;

    const buttons = document.querySelectorAll("[data-shutdown-app]");
    buttons.forEach((button) => {
      button.disabled = true;
      button.setAttribute("aria-label", "Stopping local server");
    });

    try {
      await fetch("/__shutdown", {
        method: "POST",
        headers: {
          "X-Local-Checklist-Shutdown": "true",
        },
        cache: "no-store",
      });
      document.body.classList.add("server-stopped");
      window.setTimeout(() => {
        document.body.innerHTML = '<main class="shutdown-screen"><h1>Local Checklist App stopped</h1><p>You can close this browser tab.</p></main>';
      }, 120);
    } catch {
      window.alert("The local server could not be stopped from the browser.");
      buttons.forEach((button) => {
        button.disabled = false;
        button.setAttribute("aria-label", "Stop local server");
      });
    }
  }

  function bindShutdownControls() {
    document.querySelectorAll("[data-shutdown-app]").forEach((button) => {
      button.addEventListener("click", shutdownApp);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindShutdownControls, { once: true });
  } else {
    bindShutdownControls();
  }

  global.AppCore = {
    ACCEPTED_IMAGE_DATA_URL_PREFIXES,
    DEFAULT_SCOPE,
    ENCRYPTED_STORAGE_KEY,
    ENCRYPTED_STORAGE_VERSION,
    LEGACY_PROGRESS_STORAGE_KEY,
    LEGACY_SCOPE_STORAGE_KEY,
    PENDING_IMPORT_STORAGE_KEY,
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
    shutdownApp,
    stripLegacySeedScope,
    toSafeExternalUrl,
  };
})(globalThis);
