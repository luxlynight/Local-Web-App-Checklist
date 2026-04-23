import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { test } from "node:test";

const execFileAsync = promisify(execFile);
const APP_ROOT = new URL("../app/", import.meta.url);
const ROOT = new URL("../", import.meta.url);

test("checklist data metadata matches the bundled test cases", async () => {
  const raw = await readFile(new URL("data/checklist-data.json", APP_ROOT), "utf8");
  const parsed = JSON.parse(raw);

  assert.equal(parsed.meta.totalTestCases, parsed.testCases.length);
  assert.equal(parsed.testCases.length, 130);
  assert.ok(parsed.categories.includes("Authentication"));
  assert.ok(parsed.categories.includes("Availability & Abuse"));
});

test("browser entry points include the restrictive content security policy", async () => {
  for (const page of ["protected-storage.html", "checklist.html", "scope.html"]) {
    const html = await readFile(new URL(page, APP_ROOT), "utf8");
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, /default-src 'self'/);
    assert.match(html, /object-src 'none'/);
    assert.match(html, /frame-ancestors 'none'/);
  }
});

test("browser entry points load shared core before page scripts", async () => {
  const expectedScripts = {
    "protected-storage.html": "protected-storage.js",
    "checklist.html": "app.js",
    "scope.html": "app.js",
  };

  for (const [page, pageScript] of Object.entries(expectedScripts)) {
    const html = await readFile(new URL(page, APP_ROOT), "utf8");
    assert.ok(html.indexOf("./app-core.js") < html.indexOf(`./${pageScript}`));
  }
});

test("browser entry points expose a shutdown control", async () => {
  for (const page of ["protected-storage.html", "checklist.html", "scope.html"]) {
    const html = await readFile(new URL(page, APP_ROOT), "utf8");
    assert.match(html, /data-shutdown-app/);
  }
});

test("post-login pages do not expose progress import controls", async () => {
  for (const page of ["checklist.html", "scope.html"]) {
    const html = await readFile(new URL(page, APP_ROOT), "utf8");
    assert.doesNotMatch(html, /id="import-progress"/);
    assert.doesNotMatch(html, /Import progress/);
  }
  const source = await readFile(new URL("app.js", APP_ROOT), "utf8");
  assert.doesNotMatch(source, /importProgress\(event\)/);
  assert.doesNotMatch(source, /PENDING_IMPORT_STORAGE_KEY/);
});

test("protected-storage page exposes encrypted bundle import", async () => {
  const html = await readFile(new URL("protected-storage.html", APP_ROOT), "utf8");
  assert.match(html, /class="button-row security-actions"/);
  assert.match(html, /id="choose-import-bundle"/);
  assert.match(html, /id="import-bundle"/);
  assert.match(html, /Import</);
  assert.match(html, /Stop Server/);
  assert.ok(
    html.indexOf("id=\"security-submit\"") < html.indexOf("id=\"choose-import-bundle\"")
    && html.indexOf("id=\"choose-import-bundle\"") < html.indexOf("data-shutdown-app"),
  );
});

test("protected-storage actions stay on one row", async () => {
  const css = await readFile(new URL("styles.css", APP_ROOT), "utf8");
  assert.match(css, /\.security-submit\s*\{[^}]*width: auto;/s);
  assert.match(css, /\.security-form \.security-actions\s*\{[^}]*display: grid;/s);
  assert.match(css, /\.security-form \.security-actions\s*\{[^}]*grid-template-columns: max-content minmax\(0, 1fr\);/s);
  assert.match(css, /\.security-form \.security-actions\s*\{[^}]*width: 100%;/s);
  assert.match(css, /\.security-form \.security-action-group\s*\{[^}]*display: flex;/s);
  assert.match(css, /\.security-form \.security-action-group\s*\{[^}]*flex-wrap: nowrap;/s);
  assert.match(css, /\.security-form \.security-action-group\s*\{[^}]*justify-content: flex-end;/s);
  assert.match(css, /\.security-form \.security-action-group\s*\{[^}]*justify-self: end;/s);
  assert.match(css, /\.security-form \.shutdown-button\s*\{[^}]*margin-left: 0;/s);
  assert.match(css, /\.security-form \.shutdown-button\s*\{[^}]*white-space: nowrap;/s);
});

test("scope page exposes Postman collection import", async () => {
  const html = await readFile(new URL("scope.html", APP_ROOT), "utf8");
  assert.match(html, /id="import-postman-collection"/);
  assert.match(html, /class="hidden-file-input"/);
  assert.match(html, /id="import-postman-collection"[^>]+hidden/);
  assert.doesNotMatch(html, /<div class="scope-toolbar">\s*<input id="import-postman-collection"/);
  assert.match(html, /id="choose-postman-collection"/);
  assert.match(html, /id="export-api-latex"/);
  assert.match(html, /Download API inventory LaTeX/);
  assert.match(html, /Import Postman collection/);
  assert.ok(
    html.indexOf("id=\"export-api-latex\"") < html.indexOf("id=\"choose-postman-collection\"")
    && html.indexOf("id=\"choose-postman-collection\"") < html.indexOf("id=\"paste-api-table\"")
    && html.indexOf("id=\"paste-api-table\"") < html.indexOf("id=\"add-api-row\""),
  );
});

test("checklist status pills can wrap in narrow layouts", async () => {
  const css = await readFile(new URL("styles.css", APP_ROOT), "utf8");
  assert.match(css, /\.test-card-toggle\s*\{[^}]*min-width: 0;/s);
  assert.match(css, /\.status-stack\s*\{[^}]*min-width: max-content;/s);
  assert.match(css, /\.status-stack\s*\{[^}]*align-items: flex-end;/s);
  assert.match(css, /\.status-stack\s*\{[^}]*text-align: right;/s);
  assert.match(css, /\.header-side-controls\s*\{[^}]*margin-left: auto;/s);
  assert.match(css, /\.progress-label\s*\{[^}]*white-space: nowrap;/s);
  assert.match(css, /\.progress-label\s*\{[^}]*min-width: max-content;/s);
  assert.match(css, /\.progress-label\s*\{[^}]*text-align: left;/s);
  assert.match(css, /\.progress-control-row\s*\{[^}]*justify-content: space-between;/s);
  assert.match(css, /\.status-pill\s*\{[^}]*overflow-wrap: anywhere;/s);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.test-card-toggle\s*\{[^}]*flex-direction: column;/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.status-stack\s*\{[^}]*min-width: max-content;/);
});

test("checklist card template does not render WAPT IDs", async () => {
  const html = await readFile(new URL("checklist.html", APP_ROOT), "utf8");
  assert.doesNotMatch(html, /class="test-id"/);
  assert.doesNotMatch(html, /class="na-checkbox"/);
  assert.ok(html.indexOf("class=\"status-stack\"") > html.indexOf("class=\"header-side-controls\""));
  assert.match(html, /<div class="status-stack">\s*<span class="status-pill"><\/span>\s*<span class="priority-pill"><\/span>/);
  assert.match(html, /<div class="progress-control-row">\s*<span class="progress-label"><\/span>\s*<span class="na-inline-toggle">N\/A<\/span>/);
});

test("toggling N/A keeps the card collapsed when marked", async () => {
  const source = await readFile(new URL("app.js", APP_ROOT), "utf8");
  const naHandler = source.slice(source.indexOf("const toggleNa"), source.indexOf("completedButton.disabled"));
  assert.match(naHandler, /naButton\.addEventListener\("click", toggleNa\);/);
  assert.match(source, /latest\.na = !latest\.na;/);
  assert.match(naHandler, /state\.collapsed\[testCase\.id\] = true;/);
  assert.doesNotMatch(naHandler, /state\.collapsed\[testCase\.id\] = false;/);
  assert.doesNotMatch(naHandler, /alignCardAfterRender/);
});

test("checklist progress label renders only the counter", async () => {
  const source = await readFile(new URL("app.js", APP_ROOT), "utf8");
  assert.match(source, /progress-label"\)\.textContent = `\$\{completedSteps\}\/\$\{testCase\.steps\.length\}`;/);
  assert.match(source, /progressLabel\.textContent = `\$\{completedSteps\}\/\$\{testCase\.steps\.length\}`;/);
});

test("Python launcher compiles", async () => {
  await execFileAsync("python3", ["-m", "py_compile", new URL("start.py", ROOT).pathname]);
});

test("Python launcher exposes a guarded shutdown endpoint", async () => {
  const source = await readFile(new URL("start.py", ROOT), "utf8");
  assert.match(source, /SHUTDOWN_PATH = "\/__shutdown"/);
  assert.match(source, /SHUTDOWN_HEADER = "X-Local-Checklist-Shutdown"/);
  assert.match(source, /self\.headers\.get\(SHUTDOWN_HEADER\) != "true"/);
});

test("protected-storage handles encrypted bundle import before unlock", async () => {
  const source = await readFile(new URL("protected-storage.js", APP_ROOT), "utf8");
  assert.match(source, /chooseImportBundle/);
  assert.match(source, /importBundle/);
  assert.match(source, /sessionStorage\.setItem\(PENDING_IMPORT_STORAGE_KEY, JSON\.stringify\(parsed\)\);/);
  assert.match(source, /state\.mode = "unlock";/);
  assert.match(source, /Imported encrypted checklist bundle/);
  assert.match(source, /isSupportedImportFile/);
});
