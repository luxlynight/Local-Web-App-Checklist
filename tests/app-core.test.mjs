import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const APP_PATH = new URL("../app/app.js", import.meta.url);
const CORE_PATH = new URL("../app/app-core.js", import.meta.url);

async function loadAppContext() {
  const coreSource = await readFile(CORE_PATH, "utf8");
  const source = await readFile(APP_PATH, "utf8");
  const context = {
    console,
    crypto,
    TextEncoder,
    TextDecoder,
    URL,
    Blob,
    structuredClone,
    btoa: (value) => Buffer.from(value, "binary").toString("base64"),
    atob: (value) => Buffer.from(value, "base64").toString("binary"),
    setTimeout,
    clearTimeout,
    window: {
      clearTimeout,
      setTimeout,
      location: { href: "" },
      alert() {},
    },
    document: {
      body: { dataset: {} },
      readyState: "complete",
      addEventListener() {},
      querySelector() {
        return {
          addEventListener() {},
          appendChild() {},
          classList: { add() {}, remove() {}, toggle() {} },
          dataset: {},
          querySelector() { return null; },
          querySelectorAll() { return []; },
          setAttribute() {},
        };
      },
      querySelectorAll() {
        return [];
      },
      createElement() {
        return {
          addEventListener() {},
          appendChild() {},
          classList: { add() {}, remove() {}, toggle() {} },
          dataset: {},
          querySelector() { return null; },
          querySelectorAll() { return []; },
          setAttribute() {},
        };
      },
    },
    localStorage: {
      getItem() { return null; },
      removeItem() {},
      setItem() {},
    },
    sessionStorage: {
      getItem() { return null; },
      removeItem() {},
      setItem() {},
    },
  };
  context.window.document = context.document;
  context.window.localStorage = context.localStorage;
  context.window.sessionStorage = context.sessionStorage;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(coreSource, context);
  context.window.AppCore = context.AppCore;
  vm.runInContext(source.replace("\nbootstrap();\n", "\n// bootstrap disabled for tests\n"), context);
  return context;
}

test("HTML escaping covers active markup characters", async () => {
  const app = await loadAppContext();
  assert.equal(
    app.AppCore.escapeHtml("<img src=x onerror=alert(1)> \"&\""),
    "&lt;img src=x onerror=alert(1)&gt; &quot;&amp;&quot;",
  );
});

test("progress normalization removes unsafe evidence assets", async () => {
  const app = await loadAppContext();
  const normalized = app.AppCore.normalizeProgressStore({
    "WAPT-001": {
      steps: [1, 0, "yes"],
      na: 1,
      finished: 0,
      notes: {
        evidenceAssets: {
          keep: { name: "proof.png", dataUrl: "data:image/png;base64,AAAA" },
          drop: { name: "script.svg", dataUrl: "data:image/svg+xml,<svg></svg>" },
        },
      },
    },
    "": { steps: [true] },
  });

  assert.deepEqual(Object.keys(normalized), ["WAPT-001"]);
  assert.deepEqual(normalized["WAPT-001"].steps, [true, false, true]);
  assert.equal(normalized["WAPT-001"].na, true);
  assert.equal(normalized["WAPT-001"].finished, false);
  assert.deepEqual(Object.keys(normalized["WAPT-001"].notes.evidenceAssets), ["keep"]);
});

test("encrypted state round-trips and rejects the wrong passphrase", async () => {
  const app = await loadAppContext();
  const bundle = {
    progress: {
      "WAPT-001": {
        steps: [true, false],
        na: false,
        finished: true,
        notes: { observations: "Checked login flow" },
      },
    },
    collapsed: { "WAPT-001": true },
    scope: { targetName: "Example App", environment: "local" },
  };

  const encrypted = await app.AppCore.encryptStoredState(bundle, "correct horse battery staple");
  assert.equal(encrypted.version, 1);
  assert.ok(encrypted.salt);
  assert.ok(encrypted.iv);
  assert.ok(encrypted.ciphertext);

  const decrypted = await app.AppCore.decryptStoredState(encrypted, "correct horse battery staple");
  assert.equal(decrypted.progress["WAPT-001"].notes.observations, "Checked login flow");
  assert.equal(decrypted.collapsed["WAPT-001"], true);
  assert.equal(decrypted.scope.targetName, "Example App");

  await assert.rejects(
    () => app.AppCore.decryptStoredState(encrypted, "wrong passphrase"),
    /operation-specific reason|decrypt/i,
  );
});

test("external URLs only allow HTTP and HTTPS", async () => {
  const app = await loadAppContext();
  assert.equal(app.AppCore.toSafeExternalUrl("https://example.test/a"), "https://example.test/a");
  assert.equal(app.AppCore.toSafeExternalUrl("http://example.test/a"), "http://example.test/a");
  assert.equal(app.AppCore.toSafeExternalUrl("javascript:alert(1)"), "");
  assert.equal(app.AppCore.toSafeExternalUrl("data:text/html,hello"), "");
});

test("Postman collection import maps nested requests into API rows", async () => {
  const app = await loadAppContext();
  const rows = app.parsePostmanCollection({
    info: {
      name: "Example API",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    item: [
      {
        name: "Users",
        item: [
          {
            name: "List users",
            request: {
              method: "GET",
              url: {
                raw: "{{baseUrl}}/v1/users?active=true",
                path: ["v1", "users"],
                query: [{ key: "active", value: "true" }],
              },
              description: "Fetch active users",
            },
          },
          {
            name: "Create user",
            request: {
              method: "POST",
              url: "https://api.example.test/v1/users",
            },
          },
        ],
      },
    ],
  });

  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    {
      group: "Users",
      method: "GET",
      path: "/v1/users?active=true",
      notes: "Request: List users\nFetch active users",
    },
    {
      group: "Users",
      method: "POST",
      path: "/v1/users",
      notes: "Request: Create user",
    },
  ]);
});

test("API inventory LaTeX export escapes special characters", async () => {
  const app = await loadAppContext();
  const tex = app.buildApiInventoryLatex([
    {
      group: "Users & Admin",
      method: "GET",
      path: "/v1/users/{id}?active=true&role=admin_user",
      notes: "Check 100% coverage #1\nUses $token",
    },
  ]);

  assert.match(tex, /^\\begin\{withtable\}\{Method & Path\\\\\}/);
  assert.match(tex, /GET &/);
  assert.match(tex, /admin\\_user/);
  assert.match(tex, /\\end\{withtable\}/);
  assert.doesNotMatch(tex, /Users \\& Admin/);
  assert.doesNotMatch(tex, /100\\% coverage/);
});

test("API inventory LaTeX export contains only method and path table", async () => {
  const app = await loadAppContext();
  const tex = app.buildApiInventoryLatex([
    { group: "", method: "GET", path: "/health", notes: "" },
  ], {});

  assert.equal(tex, "\\begin{withtable}{Method & Path\\\\}\nGET & /health\\\\\n\\end{withtable}\n");
});
