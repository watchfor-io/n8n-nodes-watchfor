// Prints the smoke workflows for `n8n import:workflow`. Usage: node workflows.mjs <baseUrl> [writes]
const writes = Boolean(process.argv[3]);
const credentials = { watchForApi: { id: 'watchforSmoke', name: 'WatchFor smoke' } };
const TAG = 'n8n-smoke';
const ref = (node, field = 'id') => `={{ $('${node}').first().json.${field} }}`;
const rl = (value) => ({ __rl: true, mode: 'id', value });

// Steps use the latest node version unless a third element names another one (saved workflows keep
// theirs, so version 1 is exercised too).
const LATEST = 2;

function chain(id, name, steps) {
	const nodes = [{ id: `${id}-start`, name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} }];
	const connections = {};
	let previous = 'Start';
	steps.forEach(([label, parameters, version = LATEST], index) => {
		nodes.push({
			id: `${id}-${index}`,
			name: label,
			type: 'n8n-nodes-watchfor.watchFor',
			typeVersion: version,
			position: [220 * (index + 1), 0],
			parameters,
			credentials,
			executeOnce: true,
			alwaysOutputData: true,
			onError: 'continueRegularOutput',
		});
		connections[previous] = { main: [[{ node: label, type: 'main', index: 0 }]] };
		previous = label;
	});
	return { id, name, nodes, connections, settings: { executionOrder: 'v1' }, active: false };
}

const read = chain('watchforSmokeRead', 'WatchFor smoke: read', [
	['Account Get', { resource: 'account', operation: 'get' }],
	['Account Get Plan', { resource: 'account', operation: 'getPlan' }],
	['Account Get Summary', { resource: 'account', operation: 'getSummary' }],
	['Monitor Get Many', { resource: 'monitor', operation: 'getAll', returnAll: true, filters: {} }],
	['Monitor Get Types', { resource: 'monitor', operation: 'getTypes', typeFilters: { type: 'http' } }],
	['Incident Get Many', { resource: 'incident', operation: 'getAll', limit: 5, filters: {} }],
	['Incident Get Stats', { resource: 'incident', operation: 'getStats', options: { period: '30d' } }],
	['Incident Get Stats (node v1)', { resource: 'incident', operation: 'getStats', period: '7d' }, 1],
	['Location Get Many', { resource: 'location', operation: 'getAll' }],
	['Diagnostic Get Many', { resource: 'diagnostic', operation: 'getAll' }],
	['Maintenance Window Get Many', { resource: 'maintenanceWindow', operation: 'getAll', limit: 5, filters: {} }],
	['Status Page Get Many', { resource: 'statusPage', operation: 'getAll' }],
	['Third-Party Service Get Many', { resource: 'thirdPartyService', operation: 'getAll', limit: 5, filters: { q: 'git' } }],
	['Host Get Many', { resource: 'host', operation: 'getAll', returnAll: true, filters: {} }],
	['Report Get', { resource: 'report', operation: 'get', period: '7d' }],
	['Notification Get Many', { resource: 'notification', operation: 'getAll', limit: 5, filters: {} }],
	['Activity Get Many', { resource: 'activity', operation: 'getAll', limit: 5, filters: {} }],
]);

const write = chain('watchforSmokeWrite', 'WatchFor smoke: write with cleanup', [
	['Contact Group Create', { resource: 'contactGroup', operation: 'create', name: 'n8n smoke group', additionalFields: { description: 'Temporary, no members' } }],
	['Monitor Create', { resource: 'monitor', operation: 'create', name: 'n8n smoke monitor', type: 'http', target: 'https://example.com/', locations: ['Frankfurt'], config: { mappingMode: 'defineBelow', value: { method: 'GET', timeoutSeconds: 10 } }, additionalFields: { interval: 300, tags: TAG, isPaused: true, contactGroupIds: [ref('Contact Group Create')] } }],
	['Monitor Update', { resource: 'monitor', operation: 'update', monitorId: rl(ref('Monitor Create')), updateFields: { interval: 600 } }],
	['Monitor Pause', { resource: 'monitor', operation: 'pause', monitorId: rl(ref('Monitor Create')), options: { idempotencyKey: '={{ "smoke-pause-" + $execution.id }}' } }],
	['Monitor Get', { resource: 'monitor', operation: 'get', monitorId: rl(ref('Monitor Create')), simplify: false }],
	['Alert Rule Create', { resource: 'alertRule', operation: 'create', monitorId: rl(ref('Monitor Create')), name: 'n8n smoke slow', metric: 'response_time', operator: '>', value: '5000', additionalFields: { severity: 'warning', contactGroupId: ref('Contact Group Create') } }],
	['Alert Rule Delete', { resource: 'alertRule', operation: 'delete', monitorId: rl(ref('Monitor Create')), alertRuleId: rl(ref('Alert Rule Create')) }],
	['Maintenance Window Create', { resource: 'maintenanceWindow', operation: 'create', name: 'n8n smoke window', startsAt: '2030-01-15T02:00:00Z', durationMinutes: 30, additionalFields: { monitorTags: TAG } }],
	['Maintenance Window Delete', { resource: 'maintenanceWindow', operation: 'delete', maintenanceWindowId: rl(ref('Maintenance Window Create')) }],
	['Maintenance Window Start Now', { resource: 'maintenanceWindow', operation: 'create', name: 'n8n smoke window (ended early)', startsAt: '={{ $now.toISO() }}', durationMinutes: 30, additionalFields: { monitorTags: TAG } }],
	['Maintenance Window End Now', { resource: 'maintenanceWindow', operation: 'complete', maintenanceWindowId: rl(ref('Maintenance Window Start Now')), options: { idempotencyKey: '={{ "smoke-end-" + $execution.id }}' } }],
	['Maintenance Window Delete Now', { resource: 'maintenanceWindow', operation: 'delete', maintenanceWindowId: rl(ref('Maintenance Window Start Now')) }],
	['Monitor Delete', { resource: 'monitor', operation: 'delete', monitorId: rl(ref('Monitor Create')) }],
	['Contact Group Delete', { resource: 'contactGroup', operation: 'delete', contactGroupId: rl(ref('Contact Group Create')) }],
]);

process.stdout.write(JSON.stringify(writes ? [read, write] : [read]));
