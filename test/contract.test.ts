import type { INodeProperties } from 'n8n-workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { WatchFor } from '../nodes/WatchFor/WatchFor.node';
import { createContext, type RecordedRequest } from './helpers/context';
import { createSpecChecker, type OpenApiDocument } from './helpers/openapi';
import { defaultResponder, OPERATION_PARAMS } from './helpers/operations';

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

	it.each(declared)('%s → %s still matches the published API', async (resource, operation) => {
		const ctx = createContext({ params: { resource, operation, ...OPERATION_PARAMS[resource][operation] }, responder: defaultResponder });
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		await new WatchFor().execute.call(ctx as any);
		for (const request of ctx.requests) check(request);
	});
});
