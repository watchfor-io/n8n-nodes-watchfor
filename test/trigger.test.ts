import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { WatchForTrigger } from '../nodes/WatchForTrigger/WatchForTrigger.node';
import { createContext } from './helpers/context';
import { type FakeApi, fakeApi } from './helpers/fake-api';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const monitorA = { id: 'm-a', name: 'API', tags: ['prod'] };
const monitorB = { id: 'm-b', name: 'Blog', tags: [] };

// WatchFor dates an incident from its first failing check: with a 300 s interval and a threshold of
// three it is about ten minutes old by the time it exists. Tests use such backdated timestamps.
const TEN_MINUTES_AGO = () => new Date(Date.now() - 10 * 60 * 1000).toISOString();

function incident(id: number, status: string, extra: IDataObject = {}): IDataObject {
	return {
		id,
		status,
		severity: 'critical',
		message: `Incident ${id}`,
		monitor: monitorA,
		started_at: TEN_MINUTES_AGO(),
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

		expect((await poll(params, api, state)).result).toBeNull();
	});

	it('reads a burst larger than one poll over several polls without skipping any', async () => {
		const api: FakeApi = { incidents: [incident(1, 'resolved')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.opened' };
		await poll(params, api, state);
		for (let id = 2; id <= 1101; id++) api.incidents.push(incident(id, 'resolved'));

		const first = await poll(params, api, state);
		const second = await poll(params, api, state);
		expect(first.items).toHaveLength(1000);
		expect(second.items).toHaveLength(100);
		const all = [...first.items, ...second.items].map((item) => Number(item.id));
		expect(new Set(all).size).toBe(1100);
		expect(Math.min(...all)).toBe(2);
		expect((await poll(params, api, state)).result).toBeNull();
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

		api.incidents[0] = incident(20, 'acknowledged', { acknowledged_at: new Date().toISOString() });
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

		api.incidents[1] = incident(31, 'resolved', { resolved_at: new Date().toISOString() });
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([31]);

		expect((await poll(params, api, state)).result).toBeNull();
	});

	it('catches a short incident that opened and resolved between two polls, whatever its start time', async () => {
		for (const event of ['incident.resolved', 'incident.acknowledged']) {
			const api: FakeApi = { incidents: [incident(39, 'resolved')], monitors: [] };
			const state: IDataObject = {};
			await poll({ event }, api, state);
			// started_at is ten minutes old: the first failing check, not the moment it opened
			api.incidents.push(incident(40, 'resolved', { acknowledged_at: new Date().toISOString(), resolved_at: new Date().toISOString() }));
			const second = await poll({ event }, api, state);
			expect(second.items.map((item) => item.id), event).toEqual([40]);
			expect((await poll({ event }, api, state)).result).toBeNull();
		}
	});

	it('does not report incidents that closed before activation', async () => {
		const justNow = new Date(Date.now() - 30_000).toISOString();
		const api: FakeApi = { incidents: [incident(70, 'resolved', { acknowledged_at: justNow, resolved_at: justNow })], monitors: [] };
		for (const event of ['incident.resolved', 'incident.acknowledged']) {
			const state: IDataObject = {};
			expect((await poll({ event }, api, state)).result).toBeNull();
			expect((await poll({ event }, api, state)).result).toBeNull();
		}
	});

	it('works through a burst of closed incidents over several polls instead of dropping some', async () => {
		const api: FakeApi = { incidents: Array.from({ length: 60 }, (_, i) => incident(100 + i, 'firing')), monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.resolved' };
		await poll(params, api, state);
		api.incidents = api.incidents.map((row) => ({ ...row, status: 'resolved', resolved_at: new Date().toISOString() }));

		const first = await poll(params, api, state);
		const second = await poll(params, api, state);
		expect(first.items).toHaveLength(50);
		expect(second.items).toHaveLength(10);
		expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(60);
		expect((await poll(params, api, state)).result).toBeNull();
	});

	it('reports an acknowledgement that happened just before the resolve', async () => {
		const api: FakeApi = { incidents: [incident(50, 'firing')], monitors: [] };
		const state: IDataObject = {};
		const params = { event: 'incident.acknowledged' };
		await poll(params, api, state);
		api.incidents[0] = incident(50, 'resolved', { acknowledged_at: new Date().toISOString(), resolved_at: new Date().toISOString() });
		const second = await poll(params, api, state);
		expect(second.items.map((item) => item.id)).toEqual([50]);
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

	it('reads a bounded number of pages per poll', async () => {
		const api: FakeApi = { incidents: [], monitors: Array.from({ length: 2500 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, status: 'up', tags: [] })) };
		const { ctx } = await poll({ event: 'monitor.status_changed' }, api, {});
		expect(ctx.requests.filter((r) => r.url === '/monitors').length).toBeLessThanOrEqual(11);
	});
});

describe('WatchFor Trigger: certificate or domain expiring', () => {
	const summary = {
		expiring: {
			certificates: { monitored: 1 },
			domains: { monitored: 1 },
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

		const renewed = structuredClone(summary);
		renewed.expiring.soonest[0].expires_at = '2026-12-12T00:00:00Z';
		const third = await poll(params, { ...api, summary: renewed }, state);
		expect(third.items).toHaveLength(1);
	});

	it('respects the kind filter', async () => {
		const api: FakeApi = { incidents: [], monitors: [], summary };
		const { items } = await poll({ event: 'certificate.expiring', expiryDays: 400, filters: { kinds: ['domain'] } }, api, {});
		expect(items.map((item) => item.event)).toEqual(['domain.expiring']);
	});

	it('reads every SSL and Domain monitor when the summary list is cut, so expired ones cannot hide the rest', async () => {
		const expired = Array.from({ length: 10 }, (_, i) => ({ monitor_id: `x${i}`, name: `Old ${i}`, kind: 'certificate', target: `old${i}.example`, expires_at: '2026-01-01T00:00:00Z', days_left: -300 }));
		const monitors = [
			...expired.map((item) => ({ id: item.monitor_id, name: item.name, type: 'ssl', target: item.target })),
			{ id: 'live', name: 'Shop TLS', type: 'ssl', target: 'shop.example' },
		];
		const details: Record<string, IDataObject> = {
			...Object.fromEntries(expired.map((item) => [item.monitor_id, { id: item.monitor_id, name: item.name, target: item.target, latest: { kind: 'ssl', days_until_expiry: -300, not_after: item.expires_at } }])),
			live: { id: 'live', name: 'Shop TLS', target: 'shop.example', latest: { kind: 'ssl', days_until_expiry: 5, not_after: '2026-12-09T00:00:00Z' } },
		};
		const api: FakeApi = { incidents: [], monitors, details, summary: { expiring: { certificates: { monitored: 11 }, domains: { monitored: 0 }, soonest: expired } } };
		const { items } = await poll({ event: 'certificate.expiring', expiryDays: 14, filters: { monitorIds: ['live'], kinds: ['certificate'] } }, api, {});
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ monitor_id: 'live', days_left: 5, kind: 'certificate' });
	});
});
