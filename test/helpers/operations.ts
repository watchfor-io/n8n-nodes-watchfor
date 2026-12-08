import type { IDataObject } from 'n8n-workflow';
import type { RecordedRequest } from './context';

// Shared fixtures: every declared operation with parameters that make it runnable against the
// fake API. node.test.ts checks the requests against the vendored spec; contract.test.ts checks
// the same requests against the live https://watchfor.io/openapi.json.

export const MONITOR = '23f2c5a9-fa90-4fdd-be34-168964174104';
export const PAGE = '0d1f6d44-ca81-45c9-a7a9-330cfe084d70';
export const LOCATIONS = [
	{ id: '0d1f6d44-ca81-45c9-a7a9-330cfe084d71', name: 'Frankfurt, Germany', city: 'Frankfurt', country_code: 'DE' },
	{ id: '5aa356ca-ab6c-4847-8a9b-1f880fb741a7', name: 'London, United Kingdom', city: 'London', country_code: 'GB' },
	{ id: '3b357157-6b6a-4360-9b1f-0b379bc35af0', name: 'Vilnius, Lithuania', city: 'Vilnius', country_code: 'LT' },
	{ id: '57106482-6ef1-4c66-87ab-e5b30fd48822', name: 'Vilnius, Lithuania (Browser)', city: 'Vilnius', country_code: 'LT' },
];

export const rl = (value: string) => ({ __rl: true, mode: 'id', value });

/** Generic API answers: lists for collection endpoints, an object with an id otherwise. */
export function defaultResponder(request: RecordedRequest) {
	if (request.url === '/locations') return { body: { object: 'list', data: LOCATIONS, has_more: false } };
	const isList =
		request.method === 'GET' &&
		/^\/(monitors|incidents|hosts|contacts|contact-groups|maintenance-windows|activity|notifications|status-pages|variables|on-call|third-party-services|diagnostics|reports\/schedules|meta\/monitor-types)$|\/(checks|alert-rules|announcements|components)$/.test(
			request.url,
		);
	if (isList) {
		return {
			body: {
				object: 'list',
				data: [
					{ id: 1, name: 'first', status: 'up', type: 'http', target: 'https://example.com', tags: [], extra: 'x' },
					{ id: 2, name: 'second', status: 'down', type: 'dns', target: 'example.com', tags: ['prod'], extra: 'y' },
				],
				has_more: false,
				next_cursor: null,
				locations: [{ location: 'eu', checks: 10 }],
			},
		};
	}
	return { body: { id: 'obj', object: 'thing', deleted: request.method === 'DELETE' ? true : undefined } };
}

/** Parameters that make every operation runnable against the fake API. */
export const OPERATION_PARAMS: Record<string, Record<string, IDataObject>> = {
	account: { get: {}, getPlan: {}, getSummary: {} },
	activity: { getAll: { returnAll: false, limit: 5, filters: { q: 'monitor', since: '2026-12-01' } } },
	alertRule: {
		create: { monitorId: rl(MONITOR), name: 'Slow', metric: 'response_time_ms', operator: '>', value: 2000, additionalFields: { severity: 'warning', failureThreshold: 3, regions: ['europe'] } },
		delete: { monitorId: rl(MONITOR), alertRuleId: rl('r1') },
		get: { monitorId: rl(MONITOR), alertRuleId: rl('r1') },
		getAll: { monitorId: rl(MONITOR) },
		update: { monitorId: rl(MONITOR), alertRuleId: rl('r1'), updateFields: { enabled: false, value: '3000' } },
	},
	announcement: {
		create: { statusPageId: rl(PAGE), title: 'Degraded API', body: 'Looking into it', additionalFields: { status: 'investigating', severity: 'minor', affectedComponentIds: ['c1'] } },
		delete: { statusPageId: rl(PAGE), announcementId: rl('a1') },
		get: { statusPageId: rl(PAGE), announcementId: rl('a1'), simplify: true },
		getAll: { statusPageId: rl(PAGE), returnAll: true, simplify: false },
		update: { statusPageId: rl(PAGE), announcementId: rl('a1'), body: 'Fixed', updateFields: { status: 'resolved' } },
	},
	contact: {
		create: { name: 'Nathan Smith', email: 'nathan@example.com', additionalFields: { phone: '+37060000000', groupIds: ['g1'] } },
		delete: { contactId: rl('c1') },
		get: { contactId: rl('c1') },
		getAll: { returnAll: true },
		update: { contactId: rl('c1'), updateFields: { name: 'Nathan S.' } },
	},
	contactGroup: {
		create: { name: 'On-call', additionalFields: { contactIds: ['c1', 'c2'], description: 'Night shift' } },
		delete: { contactGroupId: rl('g1') },
		get: { contactGroupId: rl('g1') },
		getAll: { returnAll: false, limit: 10 },
		update: { contactGroupId: rl('g1'), updateFields: { contactIds: ['c1'] } },
	},
	diagnostic: {
		diagnoseTarget: { target: 'example.com', maxLocations: 2, locationIds: ['Frankfurt'] },
		getAll: { simplify: true },
		run: { diagnostic: 'ping', target: 'example.com', locationId: '', optionsJson: '{"count": 3}' },
	},
	host: {
		create: { name: 'web-1', description: 'Edge' },
		delete: { hostId: rl(MONITOR) },
		get: { hostId: rl(MONITOR), simplify: true },
		getAll: { returnAll: true, filters: { status: 'offline' }, simplify: true },
		getMetrics: { hostId: rl(MONITOR), metrics: 'cpu.usage_pct, mem.used_pct', range: '6h' },
		rotateToken: { hostId: rl(MONITOR) },
	},
	incident: {
		acknowledge: { incidentId: rl('5') },
		exclude: { incidentId: rl('5'), reason: 'Probe-side DNS' },
		get: { incidentId: rl('5'), simplify: false },
		getAll: { returnAll: true, filters: {}, simplify: true },
		getPostmortem: { incidentId: rl('5') },
		getStats: { period: '7d' },
		include: { incidentId: rl('5') },
		markMaintenance: { incidentId: rl('5') },
		resolve: { incidentId: rl('5') },
		updatePostmortem: { incidentId: rl('5'), postmortemFields: { status: 'completed', impact: 'None' } },
	},
	location: { getAll: {} },
	maintenanceWindow: {
		create: { name: 'DB upgrade', startsAt: '2027-01-15T02:00:00Z', durationMinutes: 30, additionalFields: { monitorTags: 'db', suppressAlerts: true, recurrence: 'once', timezone: 'Europe/Vilnius' } },
		complete: { maintenanceWindowId: rl('w1') },
		delete: { maintenanceWindowId: rl('w1') },
		get: { maintenanceWindowId: rl('w1'), simplify: true },
		getAll: { returnAll: false, limit: 5, filters: { state: 'upcoming' }, simplify: true },
		update: { maintenanceWindowId: rl('w1'), updateFields: { enabled: false } },
	},
	monitor: {
		bulkAction: { bulkAction: 'resume', monitorIds: `${MONITOR}, 232f56c8-791b-4ec3-a0cb-77683c57672d` },
		checkNow: { monitorId: rl(MONITOR) },
		create: { name: 'API', type: 'http', target: 'https://example.com/health', locations: [LOCATIONS[2].id], additionalFields: { interval: 300, schedulingStrategy: 'roundrobin', isPaused: true, description: 'Health endpoint' } },
		delete: { monitorId: rl(MONITOR) },
		get: { monitorId: rl(MONITOR), simplify: true },
		getAll: { returnAll: false, limit: 2, filters: { tag: 'prod', type: 'http' }, simplify: true },
		getCheck: { monitorId: rl(MONITOR), runId: 'run-1' },
		getChecks: { monitorId: rl(MONITOR), returnAll: false, limit: 3, checkFilters: {}, simplify: true, includeLocations: false },
		getTypes: { typeFilter: 'http' },
		getUptime: { monitorId: rl(MONITOR), period: '7d', series: true },
		pause: { monitorId: rl(MONITOR) },
		resume: { monitorId: rl(MONITOR) },
		setExpectedChange: { monitorId: rl(MONITOR), window: 20, note: 'v2.4' },
		update: { monitorId: rl(MONITOR), updateFields: { name: 'API v2', locations: ['London'], schedulingStrategy: 'parallel' } },
	},
	notification: { getAll: { returnAll: false, limit: 5, filters: { status: 'failed', incident_id: 12 } } },
	onCallSchedule: { getAll: {} },
	report: {
		get: { period: '30d', reportOptions: { insights: false, tags: 'prod' } },
		getSchedules: {},
		updateSchedule: { frequency: 'weekly', scheduleFields: { enabled: true, recipients: 'ops@example.com' } },
	},
	statusPage: {
		create: { name: 'Acme Status', slug: 'acme', additionalFields: { isPublic: false, theme: 'auto' } },
		delete: { statusPageId: rl(PAGE) },
		get: { statusPageId: rl(PAGE), simplify: true },
		getAll: { simplify: true },
		update: { statusPageId: rl(PAGE), updateFields: { name: 'Acme' } },
	},
	statusPageComponent: {
		create: { statusPageId: rl(PAGE), name: 'API', additionalFields: { monitorTags: 'api', displayMode: 'expanded', publicCause: 'cause' } },
		delete: { statusPageId: rl(PAGE), componentId: rl('c1') },
		get: { statusPageId: rl(PAGE), componentId: rl('c1') },
		getAll: { statusPageId: rl(PAGE) },
		update: { statusPageId: rl(PAGE), componentId: rl('c1'), updateFields: { thirdPartyServiceSlug: 'github', thirdPartyComponents: 'API, Webhooks' } },
	},
	thirdPartyService: { get: { serviceSlug: rl('github') }, getAll: { returnAll: false, limit: 10, q: 'git' } },
	variable: {
		delete: { name: 'LOGIN_PASSWORD' },
		getAll: {},
		set: { name: 'LOGIN_PASSWORD', value: 's3cret', secret: true },
	},
};


/**
 * Second parameter sets with every optional field filled in, so optional body fields and filters
 * reach the spec checker too (types and enum values included).
 */
export const OPERATION_VARIANTS: Array<[string, string, IDataObject]> = [
	['monitor', 'create', {
		name: 'Full', type: 'http', target: 'https://example.com', locations: [LOCATIONS[0].id, LOCATIONS[1].id],
		config: { mappingMode: 'defineBelow', value: { method: 'POST', timeoutSeconds: 9, requestHeaders: '[{"name":"X-Test","value":"1"}]' }, schema: [{ id: 'requestHeaders', type: 'array' }] },
		additionalFields: { cloneFromMonitorId: MONITOR, configJson: '{"followRedirects": false}', contactGroupIds: ['g1', 'g2'], description: 'All fields', idempotencyKey: 'k-1', interval: 120, schedulingStrategy: 'parallel', isPaused: true, tags: 'prod, api:v2' },
	}],
	['monitor', 'update', {
		monitorId: rl(MONITOR),
		updateFields: { configJson: '{"timeoutSeconds": 20}', contactGroupIds: ['g1'], description: 'Updated', interval: 600, locations: ['London'], name: 'Renamed', schedulingStrategy: 'random', tags: 'prod', target: 'https://example.org' },
	}],
	['monitor', 'getAll', { returnAll: false, limit: 7, filters: { q: 'api', status: 'degraded', tag: 'prod', type: 'dns' }, simplify: false }],
	['monitor', 'getChecks', { monitorId: rl(MONITOR), returnAll: false, limit: 5, checkFilters: { hours: 48, success: 'passed' }, simplify: false, includeLocations: true }],
	['monitor', 'getUptime', { monitorId: rl(MONITOR), period: '1h', series: false }],
	['incident', 'getAll', { returnAll: false, limit: 5, filters: { monitorId: MONITOR, severity: 'warning', since: '2026-11-01T00:00:00Z', status: 'acknowledged', until: '2026-12-01T00:00:00Z' }, simplify: true }],
	['incident', 'updatePostmortem', {
		incidentId: rl('9'),
		postmortemFields: {
			title: 'Outage', severity: 'critical', root_cause_category: 'capacity', status: 'draft', summary: 's', impact: 'i', root_cause: 'r', detection: 'd', resolution: 'res', what_went_well: 'w', what_could_have_gone_better: 'b',
			addTimeline: { entry: [{ at: '2026-12-04T10:00:00Z', text: 'Paged' }] },
			addActionItems: { item: [{ title: 'Fix', due_date: '2026-12-20T00:00:00Z' }, { title: 'Docs' }] },
		},
	}],
	['incident', 'getStats', { period: '90d' }],
	['maintenanceWindow', 'create', {
		name: 'Weekly', startsAt: '2027-01-15T02:00:00Z', durationMinutes: 45,
		additionalFields: { description: 'Patch night', excludeFromSla: false, idempotencyKey: 'mw-1', markMaintenance: false, monitorIds: [MONITOR], monitorTags: 'db, cache', recurrence: 'weekly', recurrenceUntil: '2027-06-30T00:00:00Z', suppressAlerts: true, timezone: 'Europe/Vilnius' },
	}],
	['maintenanceWindow', 'update', {
		maintenanceWindowId: rl('w1'),
		updateFields: { description: 'Moved', durationMinutes: 30, enabled: true, excludeFromSla: true, monitorIds: [MONITOR], monitorTags: 'db', name: 'Moved', startsAt: '2027-01-16T02:00:00Z', suppressAlerts: false },
	}],
	['maintenanceWindow', 'complete', { maintenanceWindowId: rl('6a761e5b-0082-4620-98a4-174306e4fb3f'), idempotencyKey: 'mw-end-1' }],
	['statusPage', 'create', {
		name: 'Acme', slug: 'acme',
		additionalFields: { autoPublishIncidents: true, description: 'Status', dimUntrackedDays: true, logoPosition: 'center', password: 's3cret', isPublic: false, theme: 'dark', idempotencyKey: 'sp-1' },
	}],
	['statusPage', 'update', {
		statusPageId: rl(PAGE),
		updateFields: { autoPublishIncidents: false, description: 'New', dimUntrackedDays: false, logoPosition: 'right', password: 'n3w', isPublic: true, theme: 'light', name: 'Acme 2', slug: 'acme-2' },
	}],
	['statusPageComponent', 'create', {
		statusPageId: rl(PAGE), name: 'Payments',
		additionalFields: { description: 'Card payments', displayMode: 'collapsible_group', monitorIds: [MONITOR], monitorTags: 'payments', publicCause: 'full', thirdPartyComponents: 'API', thirdPartyServiceSlug: 'stripe', idempotencyKey: 'c-1' },
	}],
	['announcement', 'create', {
		statusPageId: rl(PAGE), title: 'Degraded', body: 'Looking into it',
		additionalFields: { affectedComponentIds: ['c1', 'c2'], affectedMonitorIds: `${MONITOR}`, idempotencyKey: 'a-1', severity: 'major', status: 'identified' },
	}],
	['announcement', 'update', {
		statusPageId: rl(PAGE), announcementId: rl('a1'), body: 'Monitoring the fix',
		updateFields: { affectedComponentIds: ['c1'], affectedMonitorIds: `${MONITOR}`, severity: 'critical', status: 'monitoring', title: 'Payments degraded' },
	}],
	['alertRule', 'create', {
		monitorId: rl(MONITOR), name: 'Slow', metric: 'response_time', operator: '>=', value: '2500',
		additionalFields: { contactGroupId: 'g1', durationWindow: 120, failureThreshold: 2, minFailedProbes: 2, regions: ['europe', 'north-america'], severity: 'critical', idempotencyKey: 'r-1' },
	}],
	['alertRule', 'update', {
		monitorId: rl(MONITOR), alertRuleId: rl('r1'),
		updateFields: { contactGroupId: 'g2', durationWindow: 60, enabled: true, failureThreshold: 3, metric: 'success', minFailedProbes: 1, name: 'Down', operator: '==', regions: ['asia'], severity: 'warning', value: 'false' },
	}],
	['contact', 'create', { name: 'Ops', email: 'ops@example.com', additionalFields: { groupIds: ['g1'], idempotencyKey: 'ct-1', phone: '+37060000001' } }],
	['contact', 'update', { contactId: rl('c1'), updateFields: { email: 'ops2@example.com', groupIds: ['g2'], name: 'Ops 2', phone: '+37060000002' } }],
	['contactGroup', 'create', { name: 'Night', additionalFields: { contactIds: ['c1'], description: 'Night shift', idempotencyKey: 'cg-1' } }],
	['contactGroup', 'update', { contactGroupId: rl('g1'), updateFields: { contactIds: ['c1', 'c2'], description: 'All', name: 'Everyone' } }],
	['activity', 'getAll', { returnAll: false, limit: 3, filters: { entity_id: MONITOR, entity_type: 'monitor', q: 'paused', since: '2026-12-01T00:00:00Z', until: '2026-12-04T00:00:00Z' } }],
	['notification', 'getAll', { returnAll: false, limit: 3, filters: { channel_type: 'slack', incident_id: 12, monitor_id: MONITOR, since: '2026-12-01T00:00:00Z', status: 'sent', until: '2026-12-04T00:00:00Z' } }],
	['report', 'get', { period: 'custom', from: '2026-11-01T00:00:00Z', to: '2026-11-30T00:00:00Z', reportOptions: { insights: false, monitors_table: false, response_time: false, monitor_ids: MONITOR, tags: 'prod' } }],
	['report', 'updateSchedule', { frequency: 'monthly', scheduleFields: { enabled: false, recipients: '' } }],
	['host', 'getAll', { returnAll: false, limit: 5, filters: { status: 'never' }, simplify: false }],
	['diagnostic', 'run', { diagnostic: 'dns-lookup', target: 'example.com', locationId: LOCATIONS[0].id, options: { mappingMode: 'defineBelow', value: { recordType: 'MX' } }, optionsJson: '{}', simplify: false, idempotencyKey: 'd-1' }],
	['diagnostic', 'diagnoseTarget', { target: 'example.com', maxLocations: 1, locationIds: [LOCATIONS[1].id], simplify: false }],
	['variable', 'set', { name: 'API_TOKEN', value: 'abc', secret: false }],
	['thirdPartyService', 'getAll', { returnAll: true, q: '' }],
];

// --------------------------------------------------------------------------------------------
// Node version 2: optional parameters moved into Options / Additional Fields / Filters
// collections, Create monitor's Target is required (hidden for Heartbeat), Variable → Set needs a
// Value. Operations not listed here take the same parameters in both versions.
// --------------------------------------------------------------------------------------------

const V2_OVERRIDES: Record<string, Record<string, IDataObject>> = {
	announcement: {
		update: { statusPageId: rl(PAGE), announcementId: rl('a1'), updateFields: { body: 'Fixed', status: 'resolved' } },
	},
	diagnostic: {
		diagnoseTarget: { target: 'example.com', options: { maxLocations: 2, locationIds: ['Frankfurt'] } },
		run: { diagnostic: 'ping', target: 'example.com', options: { optionsJson: '{"count": 3}' } },
	},
	host: {
		create: { name: 'web-1', additionalFields: { description: 'Edge' } },
		getMetrics: { hostId: rl(MONITOR), metrics: 'cpu.usage_pct, mem.used_pct', options: { range: '6h' } },
	},
	incident: {
		exclude: { incidentId: rl('5'), options: { reason: 'Probe-side DNS' } },
		getStats: { options: { period: '7d' } },
	},
	monitor: {
		getChecks: { monitorId: rl(MONITOR), returnAll: false, limit: 3, checkFilters: {}, simplify: true, options: {} },
		getTypes: { typeFilters: { type: 'http' } },
		getUptime: { monitorId: rl(MONITOR), options: { period: '7d', series: true } },
		setExpectedChange: { monitorId: rl(MONITOR), options: { window: 20, note: 'v2.4' } },
	},
	thirdPartyService: { getAll: { returnAll: false, limit: 10, filters: { q: 'git' } } },
	variable: { set: { name: 'LOGIN_PASSWORD', value: 's3cret', storeAs: 'secret' } },
};

export const OPERATION_PARAMS_V2: Record<string, Record<string, IDataObject>> = Object.fromEntries(
	Object.entries(OPERATION_PARAMS).map(([resource, operations]) => [
		resource,
		{ ...operations, ...(V2_OVERRIDES[resource] ?? {}) },
	]),
);

/** Version 1 variants whose parameters changed in version 2; replaced by the entries below. */
const CHANGED_IN_V2 = new Set([
	'monitor.getUptime',
	'monitor.getChecks',
	'incident.getStats',
	'maintenanceWindow.complete',
	'announcement.update',
	'diagnostic.run',
	'diagnostic.diagnoseTarget',
	'thirdPartyService.getAll',
	'variable.set',
]);

export const OPERATION_VARIANTS_V2: Array<[string, string, IDataObject]> = [
	...OPERATION_VARIANTS.filter(([resource, operation]) => !CHANGED_IN_V2.has(`${resource}.${operation}`)),
	['monitor', 'create', { name: 'Nightly backup', type: 'heartbeat', locations: [], additionalFields: { interval: 86400, idempotencyKey: 'hb-1' } }],
	['monitor', 'getUptime', { monitorId: rl(MONITOR), options: { period: '1h', series: false } }],
	['monitor', 'getChecks', { monitorId: rl(MONITOR), returnAll: false, limit: 5, checkFilters: { hours: 48, success: 'passed' }, simplify: false, options: { includeLocations: true } }],
	['monitor', 'getTypes', { typeFilters: {} }],
	['monitor', 'checkNow', { monitorId: rl(MONITOR), options: { idempotencyKey: 'now-1' } }],
	['monitor', 'pause', { monitorId: rl(MONITOR), options: { idempotencyKey: 'pause-1' } }],
	['monitor', 'resume', { monitorId: rl(MONITOR), options: { idempotencyKey: 'resume-1' } }],
	['monitor', 'bulkAction', { bulkAction: 'delete', monitorIds: MONITOR, options: { idempotencyKey: 'bulk-1' } }],
	['monitor', 'setExpectedChange', { monitorId: rl(MONITOR), options: { idempotencyKey: 'ec-1', note: 'v2.5 rollout', window: 60 } }],
	['incident', 'acknowledge', { incidentId: rl('9'), options: { idempotencyKey: 'ack-9' } }],
	['incident', 'resolve', { incidentId: rl('9'), options: { idempotencyKey: 'res-9' } }],
	['incident', 'exclude', { incidentId: rl('9'), options: { idempotencyKey: 'ex-9', reason: 'Probe-side DNS outage' } }],
	['incident', 'include', { incidentId: rl('9'), options: { idempotencyKey: 'in-9' } }],
	['incident', 'markMaintenance', { incidentId: rl('9'), options: { idempotencyKey: 'mm-9' } }],
	['incident', 'getStats', { options: { period: '90d' } }],
	['maintenanceWindow', 'complete', { maintenanceWindowId: rl('6a761e5b-0082-4620-98a4-174306e4fb3f'), options: { idempotencyKey: 'mw-end-1' } }],
	['announcement', 'update', {
		statusPageId: rl(PAGE), announcementId: rl('a1'),
		updateFields: { affectedComponentIds: ['c1'], affectedMonitorIds: `${MONITOR}`, body: 'Monitoring the fix', severity: 'critical', status: 'monitoring', title: 'Payments degraded' },
	}],
	['diagnostic', 'run', {
		diagnostic: 'dns-lookup', target: 'example.com', checkOptions: { mappingMode: 'defineBelow', value: { recordType: 'MX' } },
		options: { idempotencyKey: 'd-1', locationId: LOCATIONS[0].id, optionsJson: '{}' }, simplify: false,
	}],
	['diagnostic', 'diagnoseTarget', { target: 'example.com', options: { idempotencyKey: 'dt-1', locationIds: [LOCATIONS[1].id], maxLocations: 1 }, simplify: false }],
	['host', 'create', { name: 'web-2', additionalFields: { description: 'Edge proxy', idempotencyKey: 'h-1' } }],
	['host', 'rotateToken', { hostId: rl(MONITOR), options: { idempotencyKey: 'rot-1' } }],
	['host', 'getMetrics', { hostId: rl(MONITOR), metrics: 'load.1', options: { range: '30d' } }],
	['thirdPartyService', 'getAll', { returnAll: true, filters: { q: '' } }],
	['variable', 'set', { name: 'API_TOKEN', value: 'abc', storeAs: 'plain' }],
];
