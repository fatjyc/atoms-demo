---
root: false
targets:
  - '*'
description: 'Project formatting, linting, and editor conventions'
globs:
  - '**/*'
cursor:
  alwaysApply: true
  description: 'Project formatting, linting, and editor conventions'
  globs: []
---
# Project Formatting and Linting

Apply these conventions whenever editing this project.

## Formatting

- Use spaces, not tabs.
- Use 4 spaces for JavaScript, TypeScript, JSON, and general files.
- Use 2 spaces for YAML files.
- Keep lines at or below 100 characters where practical.
- Use double quotes, semicolons, and no trailing commas.
- Insert a final newline and trim trailing whitespace.
- Preserve trailing whitespace in Markdown only when it is intentional.

```ts
const greeting = "hello";
const items = ["one", "two"];
```

## Linting

- Treat ESLint recommended rules, type-checked TypeScript ESLint rules, and Prettier rules as authoritative.
- Keep TypeScript type-aware linting clean; do not bypass errors with `any`, `@ts-ignore`, or `@ts-expect-error`.
- Fix deprecated API usage when possible; ESLint reports `@typescript-eslint/no-deprecated` as a warning.
- Do not add dangling commas because `comma-dangle` is configured as an error.

## Project commands

- Check source linting with `pnpm lint`.
- Apply safe lint fixes with `pnpm lint:fix`.
- Build with `pnpm build` when a change affects compiled TypeScript.

## Ignored paths

Do not lint or format generated or dependency output as source: `node_modules/`, `dist/`, and `test/` are ignored by the ESLint config.
