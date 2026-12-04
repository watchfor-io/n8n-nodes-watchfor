import { describe, expect, it } from 'vitest';
import { WatchForApi } from '../credentials/WatchForApi.credentials';
import { WatchFor } from '../nodes/WatchFor/WatchFor.node';
import { WatchForTrigger } from '../nodes/WatchForTrigger/WatchForTrigger.node';

// Saved workflows store parameter names and option values. Renaming or removing one silently
// breaks them, so every description is pinned here. A diff in these snapshots must be deliberate:
// additive changes are fine in the same node version; anything that changes or removes an
// existing parameter, option value or output shape needs a new node version (see QUALITY.md).
// Update with `npx vitest run -u` and explain the change in the pull request.
describe('node and credential descriptions', () => {
	it('WatchFor node', () => {
		expect(new WatchFor().description).toMatchSnapshot();
	});

	it('WatchFor Trigger node', () => {
		expect(new WatchForTrigger().description).toMatchSnapshot();
	});

	it('WatchFor API credential', () => {
		const credential = new WatchForApi();
		expect({
			name: credential.name,
			displayName: credential.displayName,
			documentationUrl: credential.documentationUrl,
			properties: credential.properties,
			authenticate: credential.authenticate,
			test: credential.test,
		}).toMatchSnapshot();
	});
});
