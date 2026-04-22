# Repository Guidelines

## Project Structure & Module Organization

This repository packages a local-first browser checklist app in `app/`. The browser entry points are `protected-storage.html`, `checklist.html`, and `scope.html`. Shared storage, encryption, normalization, and escaping helpers live in `app-core.js`. Main checklist behavior lives in `app.js`; protected-storage setup and unlock flow lives in `protected-storage.js`; visual styling is in `styles.css`.

Checklist content is stored in `data/checklist-data.json`. Launchers for each platform sit at the repository root: `start.py`, `start.sh`, `start.command`, `start.bat`, and `start.vbs`. Root-level tests live in `tests/`.

## Build, Test, and Development Commands

- `npm test`: runs the Node test suite with the built-in `node:test` runner.
- `python3 -m json.tool app/data/checklist-data.json`: validates checklist JSON syntax.
- `python3 -m py_compile start.py`: checks the Python launcher.
- `python3 start.py`: starts the local HTTP server and opens the app.

Serve the app over local HTTP. Do not test it by opening HTML files with `file://`.

## Coding Style & Naming Conventions

Use plain JavaScript, HTML, CSS, and Python without introducing dependencies unless they are needed. Follow existing style: 2-space indentation for web files and 4-space indentation for Python.

Use `camelCase` for JavaScript variables and functions, `UPPER_SNAKE_CASE` for constants, and descriptive kebab-case or lowercase filenames for browser assets. Keep DOM IDs stable because `app.js` binds directly to them.

## Testing Guidelines

Tests use Node's built-in test runner and are placed under `tests/` with the `.test.mjs` suffix. Add tests for pure logic before changing storage, markdown rendering, import/export, or normalization behavior.

For browser behavior, document manual verification steps in the pull request until an end-to-end harness is added. At minimum, verify setup, unlock, scope edits, checklist progress, export, import, and lock.

## Commit & Pull Request Guidelines

No Git history is present, so use short imperative commit messages such as `Add storage tests` or `Fix markdown escaping`.

Pull requests should include a summary, changed user flows, test results, and screenshots or recordings for visible UI changes. Keep distribution-file changes focused and avoid unrelated formatting churn in the large `app.js`.

## Security & Configuration Tips

Do not commit real pentest notes, exported checklist bundles, API keys, or credentials. The app stores encrypted state in browser storage and keeps the active passphrase in session storage while unlocked, so treat script injection risks as high priority.
