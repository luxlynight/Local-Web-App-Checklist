# Web Application Pentest Checklist

Local-first browser app for working through a web application pentest checklist on your own machine.

## What's in the repo

- `app/`: the distributable browser app bundle
- root launchers: `start.py`, `start.sh`, `start.command`, `start.bat`, `start.vbs`
- `HOW TO RUN.txt`: plain-language startup guide
- `tests/`: automated checks for core behavior and project health
- `package.json`: Node test script for the repo

## Run it

The app is meant to be served over local HTTP, not opened with `file://`.

From the repo root:

```bash
python3 start.py
```

Platform launchers are kept at the repo root so they are easy to find:

- macOS: `start.command`
- Windows: `start.vbs` or `start.bat`
- Linux: `start.sh`

## Validate

```bash
npm test
python3 -m json.tool app/data/checklist-data.json
python3 -m py_compile start.py
```

## Feature Requests

Open an issue if you want a feature added. You can simply provide a prompt that describes what you want changed, added, or improved.

## Notes

- App state is stored locally in the browser.
- Do not commit real pentest notes, exported bundles, API keys, or credentials.
- The root `HOW TO RUN.txt` contains the user-facing run instructions.
