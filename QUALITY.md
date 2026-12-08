# Quality bar

This node is meant to be the best way to drive WatchFor from n8n. These are the rules every change
keeps, and how each one is enforced. "CI" means it fails a pull request; "review" means a
reviewer checks it with the pull request template.

## 1. n8n verification rules

| Rule | Enforced by |
| --- | --- |
| No runtime dependencies (`dependencies` empty; `n8n-workflow` is a `*` peer) | `n8n-node lint` (`no-runtime-dependencies`, `valid-peer-dependencies`) + CI package check |
| Built with `@n8n/node-cli` ≥ 0.23, strict mode, unmodified `eslint.config.mjs` | `n8n-node lint` (strict) |
| Lint passes with zero warnings | CI: `npm run lint` and `eslint . --max-warnings 0` |
| No environment variables, no file system access, no restricted globals (`setTimeout`, `process`, …) in node code | `n8n-node lint` (`no-restricted-globals`, `no-restricted-imports`); use `sleep` from `n8n-workflow` |
| MIT license, public repository, npm `repository` field matching it | review; `package.json` |
| English only in the UI, errors and docs | review |
| Published from GitHub Actions with npm provenance | `.github/workflows/publish.yml` (never `npm publish` from a laptop; `prepublishOnly` blocks it) |
| One service per package (WatchFor), trigger in the same package | review |

## 2. UX rules (n8n UX guidelines)

- **Resource → Operation** layout; every operation option has `name` (Title Case), `action`
  (sentence case, includes the resource, no articles where avoidable) and a `description` that
  says what happens, written so a person new to WatchFor and an AI model both understand it.
- **CRUD names** follow n8n: Create, Delete, Get, Get Many, Update. Operations on another object
  name it (Get Post-Mortem, Get Checks).
- **Pick, don't type.** Single objects use a `resourceLocator` (From List with search, By URL for
  dashboard links, ID). Lists that can change (monitor types, locations, contact groups, live
  checks, alert metrics, status page components) come from `loadOptions` or a `resourceMapper`,
  never hard-coded. Fixed API enums (severity, status, recurrence) may be static options.
- **Get Many** has Return All + Limit and follows `next_cursor`; responses with more than ~10
  fields offer **Simplify** (on by default) that returns the fields workflows need.
- **Delete** returns `{ "deleted": true, "id": … }`.
- **Optional parameters go in a collection** (n8n review, December 2026): **Additional Fields**
  on Create, **Update Fields** on Update, **Filters** on Get Many, **Options** on every other
  operation. The top level holds required parameters only, plus Return All, Limit, Simplify,
  resource mappers and choices that always have a value. An option the user did not add is not
  sent; its description names the default WatchFor applies. When the API decides something
  important if a field is left out (Variable → Set's `secret`), the field is a required choice
  at the top level instead (Store As, always sent).
- **Notices are short warnings only** (120 characters at most, e.g. "the output contains a token").
  Costs, plan features and how-tos go into the operation or field description (AI agents read
  those) or the README.
- **Booleans** start with "Whether…"; placeholders start with "e.g."; labels in Title Case,
  descriptions and hints in sentence case.
- **Errors explain what happened and the next step.** The node shows WatchFor's own message plus a
  hint per error code (401 key, 403 scope or plan, 404 wrong ID, 409 state, 429 rate limit or live
  check allowance, 5xx try again). Validation errors name the field (`'Locations' needs at least
  one location`). No "error/problem/failure" wording in hints.
- **Continue On Fail** returns `{ error, description }` per failed item with `pairedItem`.
- Light and dark icons (`watchfor.svg`, `watchfor.dark.svg`) on both nodes and the credential.

Covered by: `n8n-node lint` (naming, casing, `action` on every option, defaults, locator modes),
`test/node.test.ts` (every operation has an action and a description of real length; in the
latest node version every operation keeps its optional parameters in collections; notices stay
short), `test/description.snapshot.test.ts`, and review.

## 3. AI tool rules

- The action node is `usableAsTool: true`; the trigger is not.
- Every operation description reads as an instruction for a model: what the call does, what it
  returns, what it costs (live checks spend an allowance, Run Check Now has an hourly budget).
- Fields an agent fills are typed and validated before the request (`$fromAI` + node-side checks,
  e.g. numeric incident IDs), so a wrong value returns a message the model can act on.

## 4. Error and empty-state cases that must stay helpful

| Case | Expected behaviour | Checked by |
| --- | --- | --- |
| Base URL is plain http or misses /api/v1 | refused before any request / hint names the Base URL | `transport.test.ts` |
| No monitors / empty list | Get Many returns no items (n8n shows "No output data"); the trigger emits nothing | live smoke test |
| Invalid or revoked key | Credential test fails with "Unauthorized"; nodes show the API message + where to create keys | `transport.test.ts`, live |
| Read-only key on a write, plan-gated feature | 403 with the API message + hint about scope or plan; live checks name Location/plan | `node.test.ts`, live |
| 429 rate limit | waits `Retry-After` ≤ 60 s, retries 3×, then explains | `transport.test.ts` |
| Run Check Now budget, live-check allowance | stops at once with when it frees up and where to see what is left | `transport.test.ts`, `node.test.ts` |
| Deleted or unknown monitor ID | 404 with "Check the ID…" | live |
| Maintenance Window → End Now on a window that is not running | 409 with the API message + how to cancel a planned window; nothing changes; a retry with the same Idempotency Key replays the first answer | `node.test.ts`, smoke (mock), live |
| Bad config value | 400 with the field and the allowed values | live |

## 5. Versioning: never break saved workflows

- Saved workflows store parameter names, option values and rely on output shapes. Renaming or
  removing any of them breaks users silently.
- **Additive changes** (a new operation, a new optional field, a new option value) ship in the
  current node version.
- **Anything that changes or removes an existing parameter, option value, default or output
  field** ships as a new node version (`version: [1, 2]` with `@version` display options, or a
  versioned node), keeping version 1 behaviour for existing workflows.
- `test/description.snapshot.test.ts` pins every description. A snapshot diff must be deliberate:
  update with `npx vitest run -u` and explain the change (and the version decision) in the pull
  request.
- Package versions follow semver: a new node version is a minor release; removing an operation
  is never done without a deprecation period.
- Changes made before the first npm release (such as moving Create monitor's Interval into
  Additional Fields) need no new node version: no saved workflow can depend on them yet.
- How a new version is built: light versioning (`version: [1, 2]`, `defaultVersion: 2`). A
  parameter that changes gets a copy per version with `displayOptions.show['@version']`
  (`[1]` for the old one, `[{ _cnd: { gte: 2 } }]` for the new one); the handler reads the
  version with `this.getNode().typeVersion`. Every operation runs in both versions in
  `test/node.test.ts` and `test/contract.test.ts`; the example workflows use the latest version
  and only parameters it shows (`test/examples.test.ts`).
- Version history: **2** (0.3.0) optional parameters in collections, Create monitor's Target
  required and hidden for Heartbeat, Variable → Set's Value required and its Secret toggle a
  required Store As choice. **1** (0.1.1) first release.

## 6. API contract

- `test/node.test.ts` runs every operation, plus a second parameter set with every optional field
  filled in, and checks each request (method, path, query parameters, body fields, required
  fields, value types and enum values) against `test/fixtures/openapi.json`.
- `test/contract.test.ts` does the same, plus two polls of every trigger event, against the live
  `https://watchfor.io/openapi.json`
  (`npm run test:contract`), on every pull request and weekly; a failing scheduled run opens an
  issue. When the API changes, refresh the fixture from the live spec in the same pull request.

## 7. Release checklist

1. `npm run lint`, `npx eslint . --max-warnings 0`, `npm test`, `npm run test:contract`,
   `npm run build` all green.
2. Live smoke test in a local n8n (`npm run smoke`, see `scripts/smoke/README.md`): credential
   test, read operations, write operations against a test organization or the bundled mock API,
   one trigger poll, the example workflows import.
3. README, CHANGELOG and the WatchFor docs page (https://watchfor.io/docs/api/n8n) updated;
   example workflows still import and use existing operations (`test/examples.test.ts`).
4. CHANGELOG.md updated by hand, then `npm run release` locally: bumps the version, writes
   commit-based notes to RELEASES.md (`.auto-changelog`), tags and pushes; the tag starts the
   publish workflow with provenance.
5. After publish: `npx @n8n/scan-community-package n8n-nodes-watchfor` passes.

## 8. Verification self-check (2026-12-04, updated 2026-12-08)

| Guideline | Status |
| --- | --- |
| Uses the n8n-node CLI, strict lint passes, zero warnings | pass |
| Not a duplicate of an existing node; one service per package; trigger is programmatic | pass |
| Repository public, npm repository and author match (`WatchFor <hello@watchfor.io>`) | pass (public since 0.1.1) |
| MIT license, README with usage and examples | pass |
| Published from GitHub Actions with provenance | pass (every release since 0.1.2, SLSA provenance on npm) |
| No runtime dependencies | pass (the package installs as one package) |
| No environment variables or file system access in node code | pass |
| Error handling and input validation | pass |
| English only | pass |
| UX: CRUD naming, resource locators, Return All/Limit, Simplify, delete output, casing, "Whether…", "e.g." placeholders | pass |
| UX: optional parameters in collections, notices only for short warnings (n8n review 2026-12) | pass from node version 2 (0.3.0), test enforced |
| UX: sorting options for Get Many | n/a — the WatchFor API has a fixed order per list and refuses `sort` |
| UX: "Output" option (simplified / raw / selected fields) for AI tool nodes | partial — Simplify on/off; selected fields not offered |
| Credential: password field, connection test, documentation URL, icons | pass |
