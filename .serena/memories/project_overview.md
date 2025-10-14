## Purpose
Raycast extension for macOS that lets users quickly capture notes into Obsidian vaults from the Raycast command launcher.

## Tech Stack
- Raycast extension platform with React + TypeScript.
- Raycast APIs from `@raycast/api` and helpers in `@raycast/utils`.

## Structure
- `src/`: Raycast command implementations (`capture.tsx`).
- `assets/`: Icons or static assets referenced by the manifest.
- Root configuration: `package.json`, `tsconfig.json`, `.prettierrc`, `eslint.config.js`, `raycast-env.d.ts`.

## Notable Details
- Single command named `capture` defined in `package.json` manifest.
- Target platform macOS; extension packaged via Raycast tooling (ray build/lint).
- Uses Bun lockfile (`bun.lock`).