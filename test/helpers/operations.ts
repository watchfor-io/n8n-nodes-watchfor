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
		delete: { maintenanceWindowId: rl('w1') },
		get: { maintenanceWindowId: rl('w1'), simplify: true },
		getAll: { returnAll: false, limit: 5, filters: { state: 'upcoming' }, simplify: true },
		update: { maintenanceWindowId: rl('w1'), updateFields: { enabled: false } },
	},
	monitor: {
		bulkAction: { bulkAction: 'resume', monitorIds: `${MONITOR}, 232f56c8-791b-4ec3-a0cb-77683c57672d` },
		checkNow: { monitorId: rl(MONITOR) },
		create: { name: 'API', type: 'http', target: 'https://example.com/health', interval: 300, locations: [LOCATIONS[2].id], additionalFields: { schedulingStrategy: 'roundrobin', isPaused: true, description: 'Health endpoint' } },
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

