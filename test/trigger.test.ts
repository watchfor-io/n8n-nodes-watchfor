import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { WatchForTrigger } from '../nodes/WatchForTrigger/WatchForTrigger.node';
import { createContext, type RecordedRequest } from './helpers/context';
import { assertMatchesOpenApi } from './helpers/openapi';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

interface FakeApi {
	incidents: IDataObject[];
	monitors: IDataObject[];
	summary?: IDataObject;
}

/** A tiny in-memory WatchFor that answers the endpoints the trigger reads. */
function fakeApi(api: FakeApi) {
	return (request: RecordedRequest) => {
		assertMatchesOpenApi(request);
		const { url, qs } = request;
		if (url === '/incidents') {
			let rows = [...api.incidents].sort((a, b) => Number(b.id) - Number(a.id));
			if (qs.status) rows = rows.filter((row) => row.status === qs.status);
			if (qs.severity) rows = rows.filter((row) => row.severity === qs.severity);
			if (qs.monitor_id) rows = rows.filter((row) => (row.monitor as IDataObject).id === qs.monitor_id);
			if (qs.since) rows = rows.filter((row) => String(row.started_at) >= String(qs.since));
			const start = qs.cursor ? Number(qs.cursor) : 0;
			const limit = Number(qs.limit ?? 50);
			const page = rows.slice(start, start + limit);
			const more = start + limit < rows.length;
			return { body: { data: page, has_more: more, next_cursor: more ? String(start + limit) : null } };
		}
		const single = url.match(/^\/incidents\/(\d+)$/);
		if (single) {
			const row = api.incidents.find((incident) => String(incident.id) === single[1]);
			return row ? { body: row } : { statusCode: 404, body: { error: { code: 'not_found', message: 'Incident not found' } } };
		}
		if (url === '/monitors') {
			let rows = api.monitors;
			if (qs.tag) rows = rows.filter((row) => (row.tags as string[]).includes(String(qs.tag)));
			return { body: { data: rows, has_more: false, next_cursor: null } };
		}
		if (url === '/summary') return { body: api.summary ?? {} };
		return { statusCode: 404, body: { error: { code: 'not_found', message: `Unexpected ${url}` } } };
	};
}

const monitorA = { id: 'm-a', name: 'API', tags: ['prod'] };
const monitorB = { id: 'm-b', name: 'Blog', tags: [] };

function incident(id: number, status: string, extra: IDataObject = {}): IDataObject {
	return {
		id,
		status,
		severity: 'critical',
		message: `Incident ${id}`,
		monitor: monitorA,
		started_at: `2026-12-04T10:${String(id % 60).padStart(2, '0')}:00.000Z`,
		acknowledged_at: null,
		resolved_at: null,
		...extra,
	};
}

async function poll(params: IDataObject, api: FakeApi, staticData: IDataObject, mode: 'trigger' | 'manual' = 'trigger') {
	const ctx = createContext({ params: { filters: {}, simplify: true, expiryDays: 14, ...params }, responder: fakeApi(api), staticData, mode });
	const result = await new WatchForTrigger().poll.call(ctx as Any);
	return { result, ctx, items: result ? result[0].map((item) => item.json) : [] };
}

describe('WatchFor Trigger: incident opened', () => {
	it('baselines on the first poll, emits each new incident once, oldest first', async () => {
		const api: FakeApi = { incidents: [incident(10, 'resolved')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.opened' };

		expect((await poll(params, api, state)).result).toBeNull();
		expect(state.lastId).toBe(10);

		api.incidents.push(incident(11, 'firing'), incident(12, 'firing'));
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([11, 12]);
		expect(second.items[0]).toMatchObject({ event: 'incident.opened', monitor_id: 'm-a', monitor_name: 'API' });

		const third = await poll(params, api, state);
		expect(third.result).toBeNull();
	});

	it('stops paging at the last seen incident', async () => {
		const api: FakeApi = { incidents: Array.from({ length: 250 }, (_, i) => incident(i + 1, 'resolved')), monitors: [] };
		const state: IDataObject = { key: JSON.stringify({ event: 'incident.opened', filters: {}, expiryDays: 14 }), lastId: 248 };
		const { items, ctx } = await poll({ event: 'incident.opened' }, api, state);
		expect(items.map((item) => item.id)).toEqual([249, 250]);
		expect(ctx.requests).toHaveLength(1);
	});

	it('filters by severity and tag', async () => {
		const api: FakeApi = { incidents: [incident(1, 'firing')], monitors: [monitorA, monitorB] };
		const state: IDataObject = {};
		const params = { event: 'incident.opened', filters: { severities: ['warning'], tags: 'prod' } };
		await poll(params, api, state);
		api.incidents.push(
			incident(2, 'firing', { severity: 'warning' }),
			incident(3, 'firing', { severity: 'warning', monitor: monitorB }),
			incident(4, 'firing', { severity: 'critical' }),
		);
		const { items, ctx } = await poll(params, api, state);
		expect(items.map((item) => item.id)).toEqual([2]);
		expect(ctx.requests.find((r) => r.url === '/incidents')?.qs.severity).toBe('warning');
	});

	it('starts over when the event or filters change', async () => {
		const api: FakeApi = { incidents: [incident(5, 'firing')], monitors: [] };
		const state: IDataObject = {};
		await poll({ event: 'incident.opened' }, api, state);
		api.incidents.push(incident(6, 'firing'));
		const changed = await poll({ event: 'incident.opened', filters: { severities: ['critical'] } }, api, state);
		expect(changed.result).toBeNull();
		expect(state.lastId).toBe(6);
	});

	it('returns the latest incident in manual mode without touching the state', async () => {
		const api: FakeApi = { incidents: [incident(7, 'firing'), incident(8, 'resolved')], monitors: [] };
		const state: IDataObject = {};
		const { items } = await poll({ event: 'incident.opened' }, api, state, 'manual');
		expect(items.map((item) => item.id)).toEqual([8]);
		expect(state).toEqual({});
	});
});

describe('WatchFor Trigger: acknowledged and resolved', () => {
	it('emits an acknowledgement once', async () => {
		const api: FakeApi = { incidents: [incident(20, 'firing')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.acknowledged' };
		expect((await poll(params, api, state)).result).toBeNull();

		api.incidents[0] = incident(20, 'acknowledged', { acknowledged_at: '2026-12-04T10:30:00.000Z' });
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([20]);
		expect(second.items[0].event).toBe('incident.acknowledged');

		expect((await poll(params, api, state)).result).toBeNull();
	});

	it('emits a resolution once when an open incident disappears from the open list', async () => {
		const api: FakeApi = { incidents: [incident(30, 'firing'), incident(31, 'acknowledged')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.resolved' };
		await poll(params, api, state);

		api.incidents[1] = incident(31, 'resolved', { resolved_at: '2026-12-04T11:00:00.000Z' });
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([31]);

		expect((await poll(params, api, state)).result).toBeNull();
	});

	it('catches an incident that opened and resolved between two polls', async () => {
		const api: FakeApi = { incidents: [], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.resolved' };
		await poll(params, api, state);
		api.incidents.push(
			incident(40, 'resolved', { started_at: new Date().toISOString(), resolved_at: new Date().toISOString() }),
		);
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([40]);
		expect((await poll(params, api, state)).result).toBeNull();
	});

	it('reports an acknowledgement that happened just before the resolve', async () => {
		const api: FakeApi = { incidents: [incident(50, 'firing')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.acknowledged' };
		await poll(params, api, state);
		api.incidents[0] = incident(50, 'resolved', { acknowledged_at: '2026-12-04T10:31:00.000Z', resolved_at: '2026-12-04T10:40:00.000Z' });
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([50]);
	});

	it('does not report an incident that resolved shortly before activation', async () => {
		const justNow = new Date(Date.now() - 30_000).toISOString();
		const api: FakeApi = {
			incidents: [incident(70, 'resolved', { started_at: justNow, acknowledged_at: justNow, resolved_at: justNow })],
			monitors: [],
		};
		for (const event of ['incident.resolved', 'incident.acknowledged']) {
			const state: IDataObject = {};
			expect((await poll({ event }, api, state)).result).toBeNull();
			expect((await poll({ event }, api, state)).result).toBeNull();
		}
	});

	it('ignores an incident that was deleted meanwhile', async () => {
		const api: FakeApi = { incidents: [incident(60, 'firing')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.resolved' };
		await poll(params, api, state);
		api.incidents = [];
		expect((await poll(params, api, state)).result).toBeNull();
	});
});

describe('WatchFor Trigger: monitor status changed', () => {
	it('emits each change once with the previous status', async () => {
		const api: FakeApi = {
			incidents: [],
			monitors: [
				{ id: 'm1', name: 'API', status: 'up', tags: ['prod'] },
				{ id: 'm2', name: 'Blog', status: 'up', tags: [] },
			],
		};
		const state: IDataObject = {};
		const params = { event: 'monitor.status_changed', filters: { toStatuses: ['down', 'up'] } };
		expect((await poll(params, api, state)).result).toBeNull();

		api.monitors = [
			{ id: 'm1', name: 'API', status: 'down', tags: ['prod'] },
			{ id: 'm2', name: 'Blog', status: 'paused', tags: [] },
			{ id: 'm3', name: 'New', status: 'unknown', tags: [] },
		];
		const second = await poll(params, api, state);
		expect(second.items).toHaveLength(1);
		expect(second.items[0]).toMatchObject({ event: 'monitor.status_changed', id: 'm1', status: 'down', previous_status: 'up' });

		expect((await poll(params, api, state)).result).toBeNull();
	});
});

describe('WatchFor Trigger: certificate or domain expiring', () => {
	const summary = {
		expiring: {
			soonest: [
				{ monitor_id: 'm1', name: 'TLS', kind: 'certificate', target: 'example.com', expires_at: '2026-12-10T00:00:00Z', days_left: 6 },
				{ monitor_id: 'm2', name: 'Domain', kind: 'domain', target: 'example.com', expires_at: '2027-12-15T00:00:00Z', days_left: 375 },
			],
		},
	};

	it('fires once per expiry date inside the window', async () => {
		const api: FakeApi = { incidents: [], monitors: [], summary };
		const state: IDataObject = {};
		const params = { event: 'certificate.expiring', expiryDays: 14 };
		const first = await poll(params, api, state);
		expect(first.items).toHaveLength(1);
		expect(first.items[0]).toMatchObject({ event: 'certificate.expiring', monitor_id: 'm1', days_left: 6 });
		expect((await poll(params, api, state)).result).toBeNull();

		// A renewal brings a new expiry date: it may fire again when it gets close.
		const renewed = structuredClone(summary);
		renewed.expiring.soonest[0].expires_at = '2026-12-12T00:00:00Z';
		const third = await poll(params, { ...api, summary: renewed }, state);
		expect(third.items).toHaveLength(1);
	});

	it('respects the kind filter', async () => {
		const api: FakeApi = { incidents: [], monitors: [], summary };
		const { items } = await poll(
			{ event: 'certificate.expiring', expiryDays: 400, filters: { kinds: ['domain'] } },
			api,
			{},
		);
		expect(items.map((item) => item.event)).toEqual(['domain.expiring']);
	});
});
