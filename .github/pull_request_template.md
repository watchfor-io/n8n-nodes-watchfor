## What changes

<!-- One or two sentences: the user-visible change and why. -->

## Checklist

- [ ] `npm run lint` and `npx eslint . --max-warnings 0` are clean
- [ ] `npm test` passes; `npm run test:contract` passes against https://watchfor.io/openapi.json
- [ ] Description snapshots: unchanged, or updated on purpose (`npx vitest run -u`) and explained below
- [ ] No existing parameter, option value, default or output field renamed or removed, or a new node version added for it (see QUALITY.md §5)
- [ ] Optional parameters are in a collection (Additional Fields / Update Fields / Filters / Options); notices are short warnings only
- [ ] New lists come from the API (loadOptions / resourceMapper), not hard-coded
- [ ] Errors for the new paths show the API message and a next step
- [ ] README, CHANGELOG and https://watchfor.io/docs/api/n8n updated
- [ ] Example workflows still import (`test/examples.test.ts`) and still make sense
- [ ] Live smoke test done in a local n8n (`npm run smoke`): credential test, the changed operations, one trigger poll
- [ ] Version bump needed? If yes, which and why

## Snapshot or version notes

<!-- Required when a description snapshot changed. -->
