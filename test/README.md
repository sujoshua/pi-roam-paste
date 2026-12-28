# Tests

## Requirements

- Node.js 26.15.1 or newer and npm
- Chromium for the browser tier; set `CHROMIUM_BIN` if it is not in a default location
- Dependencies installed with `npm ci --ignore-scripts`

## Usage

Run all checks before committing:

```sh
npm run verify
```

| Command | Scope |
| --- | --- |
| `npm run check` | TypeScript, Biome, `pi-roam plugin check` |
| `npm test` | Pure helper tests in `paste.ts` |
| `npm run test:page` | Composer component tests in jsdom |
| `npm run test:browser` | End-to-end tests in Pi Roam and Chromium |

Browser cases can be narrowed with `npm run test:browser -- --case <id>`, `--look desktop|phone`, or `--file <name>`. Run `npm run test:browser -- --doctor` to check the environment, or `-- --clean` to clean an interrupted run. Runner details live in `test/browser/run.mjs`.
