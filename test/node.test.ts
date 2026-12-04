import { NodeOperationError, type IDataObject, type INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { WatchFor } from '../nodes/WatchFor/WatchFor.node';
import { createContext, type RecordedRequest } from './helpers/context';
import { assertMatchesOpenApi } from './helpers/openapi';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const MONITOR = '23f2c5a9-fa90-4fdd-be34-168964174104';
const PAGE = '0d1f6d44-ca81-45c9-a7a9-330cfe084d70';
const LOCATIONS = [
	{ id: '0d1f6d44-ca81-45c9-a7a9-330cfe084d71', name: 'Frankfurt, Germany', city: 'Frankfurt', country_code: 'DE' },
	{ id: '5aa356ca-ab6c-4847-8a9b-1f880fb741a7', name: 'London, United Kingdom', city: 'London', country_code: 'GB' },
	{ id: '3b357157-6b6a-4360-9b1f-0b379bc35af0', name: 'Vilnius, Lithuania', city: 'Vilnius', country_code: 'LT' },
	{ id: '57106482-6ef1-4c66-87ab-e5b30fd48822', name: 'Vilnius, Lithuania (Browser)', city: 'Vilnius', country_code: 'LT' },
];

const rl = (value: string) => ({ __rl: true, mode: 'id', value });

/** Generic API answers: lists for collection endpoints, an object with an id otherwise. */
function defaultResponder(request: RecordedRequest) {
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

async function run(params: IDataObject | IDataObject[], opts: { responder?: typeof defaultResponder; items?: number; continueOnFail?: boolean } = {}) {
	const ctx = createContext({
		params,
		responder: opts.responder ?? defaultResponder,
		items: Array.from({ length: opts.items ?? 1 }, () => ({ json: {} })),
		continueOnFail: opts.continueOnFail,
	});
	const node = new WatchFor();
	const output = await node.execute.call(ctx as Any);
	return { ctx, output: output[0] };
}

describe('WatchFor node description', () => {
	const node = new WatchFor();
	const properties = node.description.properties as INodeProperties[];
	const resources = (properties.find((p) => p.name === 'resource')?.options ?? []) as Array<{ value: string }>;

	it('is usable as an AI tool and exposes every resource', () => {
		expect(node.description.usableAsTool).toBe(true);
		expect(resources.map((r) => r.value)).toHaveLength(19);
	});

	it('gives every operation an action and a description (needed for AI tool use)', () => {
		const operationProps = properties.filter((p) => p.name === 'operation');
		let count = 0;
		for (const prop of operationProps) {
			for (const option of (prop.options ?? []) as Array<{ action?: string; description?: string }>) {
				count++;
				expect(option.action, JSON.stringify(option)).toBeTruthy();
				expect((option.description ?? '').length).toBeGreaterThan(15);
			}
		}
		expect(count).toBeGreaterThanOrEqual(80);
	});
});

describe('Monitor', () => {
	it('creates a monitor with config fields, JSON config, contact groups and location names', async () => {
		const { ctx, output } = await run({
			resource: 'monitor',
			operation: 'create',
			name: 'Marketing site',
			type: 'http',
			target: 'https://example.com',
			interval: 60,
			locations: 'Frankfurt, London',
			config: { mappingMode: 'defineBelow', value: { method: 'HEAD', timeoutSeconds: 10, followRedirects: null, expectedStatusCodes: '["200","204"]' } },
			additionalFields: {
				tags: 'prod, web',
				contactGroupIds: ['g1'],
				configJson: '{"timeoutSeconds": 12}',
				idempotencyKey: 'create-site',
			},
		});
		const create = ctx.requests.find((r) => r.method === 'POST')!;
		expect(create.url).toBe('/monitors');
		expect(create.headers['Idempotency-Key']).toBe('create-site');
		expect(create.body).toEqual({
			name: 'Marketing site',
			type: 'http',
			target: 'https://example.com',
			interval: 60,
			locations: [LOCATIONS[0].id, LOCATIONS[1].id],
			tags: ['prod', 'web'],
			config: { method: 'HEAD', timeoutSeconds: 12, expectedStatusCodes: ['200', '204'], notificationGroupIds: ['g1'] },
		});
		expect(output).toHaveLength(1);
	});

	it('refuses to create a non-heartbeat monitor without locations, with a readable message', async () => {
		const error = await run({
			resource: 'monitor',
			operation: 'create',
			name: 'x',
			type: 'http',
			target: 'https://example.com',
			interval: 60,
			locations: [],
			additionalFields: {},
		}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect((error as Error).message).toContain('Locations');
	});

	it('creates a heartbeat monitor without target or locations', async () => {
		const { ctx } = await run({
			resource: 'monitor',
			operation: 'create',
			name: 'Nightly backup',
			type: 'heartbeat',
			target: '',
			interval: 86400,
			locations: [],
			additionalFields: {},
		});
		expect(ctx.requests[0].body).toEqual({ name: 'Nightly backup', type: 'heartbeat', target: 'heartbeat', interval: 86400 });
	});

	it('names an ambiguous location instead of guessing', async () => {
		const error = await run({
			resource: 'monitor',
			operation: 'create',
			name: 'x',
			type: 'http',
			target: 'https://example.com',
			interval: 60,
			locations: ['Vilnius'],
			additionalFields: {},
		}).catch((e: unknown) => e);
		expect((error as Error).message).toContain('more than one location');
	});

	it('updates only the fields that were set', async () => {
		const { ctx } = await run({
			resource: 'monitor',
			operation: 'update',
			monitorId: rl(MONITOR),
			updateFields: { interval: 120, tags: 'prod', configJson: '{"requestHeaders": null}' },
		});
		expect(ctx.requests[0]).toMatchObject({ method: 'PATCH', url: `/monitors/${MONITOR}` });
		expect(ctx.requests[0].body).toEqual({ interval: 120, tags: ['prod'], config: { requestHeaders: null } });
	});

	it('refuses an empty update', async () => {
		const error = await run({ resource: 'monitor', operation: 'update', monitorId: rl(MONITOR), updateFields: {} }).catch(
			(e: unknown) => e,
		);
		expect((error as Error).message).toBe('Nothing to update');
	});

	it('returns all monitors across pages, simplified', async () => {
		const pages: Record<string, IDataObject> = {
			start: { data: [{ id: 'a', name: 'A', type: 'http', status: 'up', config: { big: true }, alerting_state: {} }], has_more: true, next_cursor: 'n' },
			n: { data: [{ id: 'b', name: 'B', type: 'dns', status: 'down', current_incident: { id: 7 } }], has_more: false, next_cursor: null },
		};
		const { ctx, output } = await run(
			{ resource: 'monitor', operation: 'getAll', returnAll: true, filters: { status: 'down', q: '' }, simplify: true },
			{ responder: (r) => ({ body: pages[(r.qs.cursor as string) ?? 'start'] }) },
		);
		expect(ctx.requests).toHaveLength(2);
		expect(ctx.requests[0].qs).toEqual({ status: 'down', limit: 100 });
		expect(output.map((item) => item.json.id)).toEqual(['a', 'b']);
		expect(output[0].json).not.toHaveProperty('config');
		expect(output[1].json.current_incident_id).toBe(7);
	});

	it('returns { deleted: true } on delete', async () => {
		const { output } = await run({ resource: 'monitor', operation: 'delete', monitorId: rl(MONITOR) });
		expect(output[0].json).toMatchObject({ deleted: true, id: 'obj' });
	});

	it('maps the check result filter to success=false', async () => {
		const { ctx, output } = await run({
			resource: 'monitor',
			operation: 'getChecks',
			monitorId: rl(MONITOR),
			returnAll: false,
			limit: 5,
			checkFilters: { hours: 6, success: 'failed' },
			simplify: true,
			includeLocations: true,
		});
		expect(ctx.requests[0].qs).toEqual({ hours: 6, success: 'false', limit: 5 });
		expect(output.at(-1)?.json).toMatchObject({ object: 'location_breakdown', location: 'eu' });
	});

	it('limits bulk actions to 100 IDs', async () => {
		const ids = Array.from({ length: 101 }, (_, i) => `id-${i}`).join(',');
		const error = await run({ resource: 'monitor', operation: 'bulkAction', bulkAction: 'pause', monitorIds: ids }).catch(
			(e: unknown) => e,
		);
		expect((error as Error).message).toContain('1 to 100');
	});
});

describe('Incident', () => {
	it('passes filters as query parameters with ISO dates', async () => {
		const { ctx } = await run({
			resource: 'incident',
			operation: 'getAll',
			returnAll: false,
			limit: 10,
			filters: { status: 'resolved', severity: 'critical', since: '2026-12-01T00:00:00Z', monitorId: MONITOR },
			simplify: true,
		});
		expect(ctx.requests[0].url).toBe('/incidents');
		expect(ctx.requests[0].qs).toMatchObject({ status: 'resolved', severity: 'critical', monitor_id: MONITOR, limit: 10 });
		expect(ctx.requests[0].qs.since).toBe('2026-12-01T00:00:00.000Z');
	});

	it('accepts "#4743" and rejects non-numeric incident IDs', async () => {
		const { ctx } = await run({ resource: 'incident', operation: 'acknowledge', incidentId: rl('#4743') });
		expect(ctx.requests[0]).toMatchObject({ method: 'POST', url: '/incidents/4743/acknowledge' });
		const error = await run({ resource: 'incident', operation: 'get', incidentId: rl('abc'), simplify: true }).catch(
			(e: unknown) => e,
		);
		expect((error as Error).message).toContain('numeric');
	});

	it('builds a post-mortem update with sections, timeline and action items', async () => {
		const { ctx } = await run({
			resource: 'incident',
			operation: 'updatePostmortem',
			incidentId: rl('12'),
			postmortemFields: {
				title: 'API outage',
				summary: 'Five minutes of 502s',
				root_cause_category: 'deploy',
				addTimeline: { entry: [{ at: '2026-12-04T10:00:00Z', text: 'Deploy started' }] },
				addActionItems: { item: [{ title: 'Add canary', due_date: '2026-12-11T00:00:00' }] },
			},
		});
		expect(ctx.requests[0].body).toEqual({
			title: 'API outage',
			root_cause_category: 'deploy',
			sections: { summary: 'Five minutes of 502s' },
			add_timeline: [{ at: '2026-12-04T10:00:00.000Z', text: 'Deploy started' }],
			add_action_items: [{ title: 'Add canary', due_date: '2026-12-11' }],
		});
	});
});

describe('Diagnostic', () => {
	it('sends target, merged options and a resolved location', async () => {
		const { ctx } = await run({
			resource: 'diagnostic',
			operation: 'run',
			diagnostic: 'dns-lookup',
			target: 'example.com',
			locationId: 'London',
			options: { mappingMode: 'defineBelow', value: { recordType: 'A' } },
			optionsJson: '{"recordType":"MX"}',
		});
		const post = ctx.requests.find((r) => r.method === 'POST')!;
		expect(post.url).toBe('/diagnostics/dns-lookup');
		expect(post.body).toEqual({ target: 'example.com', options: { recordType: 'MX' }, location_id: LOCATIONS[1].id });
	});

	it('reports invalid JSON options by field name', async () => {
		const error = await run({
			resource: 'diagnostic',
			operation: 'run',
			diagnostic: 'ping',
			target: 'example.com',
			locationId: '',
			optionsJson: '{nope',
		}).catch((e: unknown) => e);
		expect((error as Error).message).toContain('Options (JSON)');
	});
});

describe('Error handling', () => {
	it('continues on fail with the API message and hint per item', async () => {
		const { output } = await run(
			[
				{ resource: 'account', operation: 'get' },
				{ resource: 'account', operation: 'get' },
			],
			{
				items: 2,
				continueOnFail: true,
				responder: () => ({ statusCode: 403, body: { error: { code: 'forbidden', message: 'This key is read-only' } } }),
			},
		);
		expect(output).toHaveLength(2);
		expect(output[0].json.error).toBe('This key is read-only');
		expect(String(output[0].json.description)).toContain('write scope');
		expect(output[1].pairedItem).toEqual({ item: 1 });
	});
});

/** Parameters that make every operation runnable against the fake API. */
const OPERATION_PARAMS: Record<string, Record<string, IDataObject>> = {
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

describe('Every operation', () => {
	const node = new WatchFor();
	const properties = node.description.properties as INodeProperties[];
	const declared: Array<[string, string]> = [];
	for (const prop of properties.filter((p) => p.name === 'operation')) {
		const resource = (prop.displayOptions?.show?.resource as string[])[0];
		for (const option of (prop.options ?? []) as Array<{ value: string }>) declared.push([resource, option.value]);
	}

	it('has a test fixture for each declared operation', () => {
		const missing = declared.filter(([resource, operation]) => !OPERATION_PARAMS[resource]?.[operation]);
		expect(missing).toEqual([]);
	});

	it.each(declared)('%s → %s sends a request that exists in the WatchFor OpenAPI spec', async (resource, operation) => {
		const { ctx, output } = await run({ resource, operation, ...OPERATION_PARAMS[resource][operation] });
		expect(ctx.requests.length).toBeGreaterThan(0);
		for (const request of ctx.requests) assertMatchesOpenApi(request);
		expect(output.length).toBeGreaterThan(0);
	});
});
