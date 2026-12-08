import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { WatchFor } from '../nodes/WatchFor/WatchFor.node';
import { WatchForTrigger } from '../nodes/WatchForTrigger/WatchForTrigger.node';
import { createContext, type RecordedRequest } from './helpers/context';
import { fakeApi } from './helpers/fake-api';
import { createSpecChecker, type OpenApiDocument } from './helpers/openapi';
import {
	defaultResponder,
	OPERATION_PARAMS,
	OPERATION_PARAMS_V2,
	OPERATION_VARIANTS,
	OPERATION_VARIANTS_V2,
} from './helpers/operations';

// Contract test against the live API description. It runs every operation of the node against
// the fake API, then checks each recorded request (method, path, query parameters, body fields)
// against https://watchfor.io/openapi.json. Runs with `npm run test:contract`, on every pull
// request and weekly in CI; a scheduled failure opens an issue.
// Vitest exposes the environment on import.meta.env (the community lint forbids `process`).
const SPEC_URL = (import.meta as unknown as { env: Record<string, string | undefined> }).env.WATCHFOR_OPENAPI_URL;

describe.skipIf(!SPEC_URL)('contract with the live WatchFor OpenAPI spec', () => {
	let check: (request: RecordedRequest) => void;

	beforeAll(async () => {
		const response = await fetch(SPEC_URL as string);
		expect(response.ok, `GET ${SPEC_URL} answered ${response.status}`).toBe(true);
		check = createSpecChecker((await response.json()) as OpenApiDocument);
	});

	const properties = new WatchFor().description.properties as INodeProperties[];
	const declared: Array<[string, string]> = [];
	for (const prop of properties.filter((p) => p.name === 'operation')) {
		const resource = (prop.displayOptions?.show?.resource as string[])[0];
		for (const option of (prop.options ?? []) as Array<{ value: string }>) declared.push([resource, option.value]);
	}

	// Both node versions: saved workflows keep the version they were built with.
	const cases: Array<[number, string, string, IDataObject]> = [
		...declared.map(([resource, operation]) => [1, resource, operation, OPERATION_PARAMS[resource][operation]] as [number, string, string, IDataObject]),
		...OPERATION_VARIANTS.map(([resource, operation, params]) => [1, resource, operation, params] as [number, string, string, IDataObject]),
		...declared.map(([resource, operation]) => [2, resource, operation, OPERATION_PARAMS_V2[resource][operation]] as [number, string, string, IDataObject]),
		...OPERATION_VARIANTS_V2.map(([resource, operation, params]) => [2, resource, operation, params] as [number, string, string, IDataObject]),
	];

	it.each(cases)('v%i %s → %s still matches the published API', async (typeVersion, resource, operation, params) => {
		const ctx = createContext({ params: { resource, operation, ...params }, responder: defaultResponder, typeVersion });
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		await new WatchFor().execute.call(ctx as any);
		for (const request of ctx.requests) check(request);
	});

	it.each(['incident.opened', 'incident.acknowledged', 'incident.resolved', 'monitor.status_changed', 'certificate.expiring'])(
		'trigger %s polls only documented endpoints and parameters',
		async (event) => {
			const incidents = [{ id: 2, status: 'firing', severity: 'critical', monitor: { id: 'm1' }, started_at: '2026-12-04T10:00:00Z' }];
			const monitors = [{ id: 'm1', name: 'API', type: 'ssl', status: 'up', tags: ['prod'] }];
			const summary = { expiring: { certificates: { monitored: 20 }, domains: { monitored: 0 }, soonest: [] } };
			const details = { m1: { id: 'm1', name: 'API', target: 'example.com', latest: { kind: 'ssl', days_until_expiry: 3, not_after: '2026-12-07T00:00:00Z' } } };
			const staticData: IDataObject = {};
			for (let round = 0; round < 2; round++) {
				const ctx = createContext({
					params: { event, filters: { severities: ['critical'], tags: 'prod', monitorIds: ['m1'] }, simplify: true, expiryDays: 14 },
					responder: fakeApi({ incidents, monitors, summary, details }, (request) => check(request)),
					staticData,
				});
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				await new WatchForTrigger().poll.call(ctx as any);
				expect(ctx.requests.length).toBeGreaterThan(0);
			}
		},
	);
});
