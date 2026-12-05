import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { WatchFor } from '../nodes/WatchFor/WatchFor.node';
import { createContext } from './helpers/context';
import { assertMatchesOpenApi } from './helpers/openapi';
import { defaultResponder, LOCATIONS, MONITOR, OPERATION_PARAMS, OPERATION_VARIANTS, rl } from './helpers/operations';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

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
			locations: 'Frankfurt, London',
			config: {
				mappingMode: 'defineBelow',
				value: { method: 'HEAD', timeoutSeconds: 10, followRedirects: null, expectedStatusCodes: '["200","204"]' },
				schema: [{ id: 'expectedStatusCodes', type: 'array' }],
			},
			additionalFields: {
				interval: 60,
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

	it('leaves the location rule to the API: types that place themselves are sent without locations', async () => {
		for (const type of ['safe_browsing', 'ports']) {
			const { ctx } = await run({
				resource: 'monitor',
				operation: 'create',
				name: 'x',
				type,
				target: 'example.com',
				locations: [],
				additionalFields: {},
			});
			expect(ctx.requests[0].body).toEqual({ name: 'x', type, target: 'example.com' });
		}
	});

	it('omits the interval so the API applies the default for the type', async () => {
		const { ctx } = await run({ resource: 'monitor', operation: 'create', name: 'x', type: 'http', target: 'https://example.com', locations: [LOCATIONS[0].id], additionalFields: {} });
		expect(ctx.requests[0].body).not.toHaveProperty('interval');
	});

	it('sends a JSON-looking string field as text and decodes only array or object fields', async () => {
		const { ctx } = await run({
			resource: 'monitor',
			operation: 'create',
			name: 'GraphQL',
			type: 'api',
			target: 'https://example.com/graphql',
			locations: [LOCATIONS[0].id],
			config: {
				mappingMode: 'defineBelow',
				value: { requestBody: '{"query":"{ ping }"}', expectedStatusCodes: '["200"]' },
				schema: [
					{ id: 'requestBody', type: 'string' },
					{ id: 'expectedStatusCodes', type: 'array' },
				],
			},
			additionalFields: {},
		});
		expect((ctx.requests[0].body as { config: unknown }).config).toEqual({ requestBody: '{"query":"{ ping }"}', expectedStatusCodes: ['200'] });
	});

	it('creates a heartbeat monitor without target or locations', async () => {
		const { ctx } = await run({
			resource: 'monitor',
			operation: 'create',
			name: 'Nightly backup',
			type: 'heartbeat',
			target: '',
			locations: [],
			additionalFields: { interval: 86400 },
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

describe('Maintenance window', () => {
	const WINDOW = '6a761e5b-0082-4620-98a4-174306e4fb3f';
	const ended = {
		id: WINDOW, object: 'maintenance_window', name: 'Deploy api', state: 'ended', recurrence: 'once', enabled: true,
		starts_at: '2026-12-05T10:00:00Z', duration_minutes: 30, next_run_at: null,
		ended_at: '2026-12-05T10:07:12Z', planned_end_at: '2026-12-05T10:30:00Z',
	};

	it('End Now posts to /complete without a body, sends the idempotency key and returns the window as WatchFor sends it', async () => {
		const { ctx, output } = await run(
			{ resource: 'maintenanceWindow', operation: 'complete', maintenanceWindowId: rl(WINDOW), idempotencyKey: 'deploy-42-end' },
			{ responder: () => ({ body: ended }) },
		);
		expect(ctx.requests).toHaveLength(1);
		expect(ctx.requests[0]).toMatchObject({ method: 'POST', url: `/maintenance-windows/${WINDOW}/complete` });
		expect(ctx.requests[0].body).toBeUndefined();
		expect(ctx.requests[0].headers['Idempotency-Key']).toBe('deploy-42-end');
		expect(output[0].json).toEqual(ended);
	});

	it('End Now on a window that is not running shows the API message and says what to do instead', async () => {
		const error = await run(
			{ resource: 'maintenanceWindow', operation: 'complete', maintenanceWindowId: rl(WINDOW) },
			{ responder: () => ({ statusCode: 409, body: { error: { code: 'conflict', message: 'This maintenance window is not running (upcoming)' } } }) },
		).catch((e: unknown) => e);
		expect((error as Error).message).toBe('This maintenance window is not running (upcoming)');
		expect((error as { description?: string }).description).toContain('Only a running window can be ended now');
		expect((error as { description?: string }).description).toContain('Delete');
	});

	it('keeps the generic conflict hint for other operations', async () => {
		const error = await run(
			{ resource: 'maintenanceWindow', operation: 'update', maintenanceWindowId: rl(WINDOW), updateFields: { enabled: false } },
			{ responder: () => ({ statusCode: 409, body: { error: { code: 'conflict', message: 'Conflict' } } }) },
		).catch((e: unknown) => e);
		expect((error as { description?: string }).description).toContain('current state of the object');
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

describe('Diagnostic output', () => {
	const runResponse = {
		object: 'diagnostic_run', tool: 'ssl-check', target: 'example.com', success: true, error: null,
		location: { id: 'l', name: 'Frankfurt, Germany', region: 'Europe' }, duration_ms: 812,
		result: { days_until_expiry: 41 }, grade: { letter: 'A', label: 'Good' }, remaining: 24,
		allowance: { limit: 25, remaining: 24 }, upgrade_url: 'https://watchfor.io/pricing',
	};

	it('returns a simplified run by default and the full object when Simplify is off', async () => {
		const params = { resource: 'diagnostic', operation: 'run', diagnostic: 'ssl-check', target: 'example.com', locationId: '' };
		const simple = await run({ ...params, simplify: true }, { responder: () => ({ body: runResponse }) });
		expect(simple.output[0].json).toEqual({
			tool: 'ssl-check', target: 'example.com', success: true, error: null, location: 'Frankfurt, Germany',
			region: 'Europe', duration_ms: 812, grade: 'A', remaining_this_hour: 24, result: { days_until_expiry: 41 },
		});
		const raw = await run({ ...params, simplify: false }, { responder: () => ({ body: runResponse }) });
		expect(raw.output[0].json).toHaveProperty('allowance');
	});

	it('explains a spent live-check allowance instead of the generic rate limit', async () => {
		const error = await run(
			{ resource: 'diagnostic', operation: 'run', diagnostic: 'ssl-check', target: 'example.com', locationId: '' },
			{ responder: () => ({ statusCode: 429, headers: { 'retry-after': '1200' }, body: { error: { code: 'rate_limited', message: 'Hourly allowance for ssl-check used up' } } }) },
		).catch((e: unknown) => e);
		expect((error as Error).message).toBe('Hourly allowance for ssl-check used up');
		expect((error as { description?: string }).description).toContain('Diagnostic → Get Many');
	});

	it('names the plan when a live check or its location is not included', async () => {
		const error = await run(
			{ resource: 'diagnostic', operation: 'run', diagnostic: 'ping', target: 'example.com', locationId: LOCATIONS[0].id },
			{ responder: () => ({ statusCode: 403, body: { error: { code: 'forbidden', message: 'Choosing a location needs a paid plan' } } }) },
		).catch((e: unknown) => e);
		expect((error as { description?: string }).description).toContain('Location to Automatic');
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

describe('Every operation with all optional fields', () => {
	it.each(OPERATION_VARIANTS)('%s → %s (full parameter set) matches the spec, types and enums included', async (resource, operation, params) => {
		const { ctx, output } = await run({ resource, operation, ...params });
		expect(ctx.requests.length).toBeGreaterThan(0);
		for (const request of ctx.requests) assertMatchesOpenApi(request);
		expect(output.length).toBeGreaterThan(0);
	});
});
