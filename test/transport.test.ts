import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import {
	retryAfterSeconds,
	watchForApiRequest,
	watchForApiRequestAllItems,
} from '../nodes/WatchFor/transport';
import { createContext } from './helpers/context';

// The transport only needs the parts of the n8n context the fake implements.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

describe('watchForApiRequest', () => {
	it('uses the credential base URL without a trailing slash, drops empty query values and sends the idempotency key', async () => {
		const ctx = createContext({ responder: () => ({ body: { ok: true } }) });
		const result = await watchForApiRequest.call(
			ctx as Any,
			'POST',
			'/monitors',
			{ name: 'Site' },
			{ cursor: undefined, q: '', limit: 10 },
			{ idempotencyKey: 'abc' },
		);
		expect(result).toEqual({ ok: true });
		const [request] = ctx.requests;
		expect(request.baseURL).toBe('https://watchfor.example/api/v1');
		expect(request.url).toBe('/monitors');
		expect(request.qs).toEqual({ limit: 10 });
		expect(request.headers['Idempotency-Key']).toBe('abc');
		expect(request.body).toEqual({ name: 'Site' });
	});

	it('falls back to the public API when the credential has no base URL', async () => {
		const ctx = createContext({ credentials: { apiKey: 'k', baseUrl: '' } });
		await watchForApiRequest.call(ctx as Any, 'GET', '/me');
		expect(ctx.requests[0].baseURL).toBe('https://watchfor.io/api/v1');
	});

	it('never sends a body on GET', async () => {
		const ctx = createContext();
		await watchForApiRequest.call(ctx as Any, 'GET', '/me', { stray: true });
		expect(ctx.requests[0].body).toBeUndefined();
	});

	it('waits out a 429 with Retry-After and retries', async () => {
		let calls = 0;
		const ctx = createContext({
			responder: () => {
				calls++;
				return calls === 1
					? { statusCode: 429, headers: { 'retry-after': '0' }, body: { error: { code: 'rate_limited', message: 'Slow down' } } }
					: { statusCode: 200, body: { ok: true } };
			},
		});
		const result = await watchForApiRequest.call(ctx as Any, 'GET', '/monitors');
		expect(result).toEqual({ ok: true });
		expect(calls).toBe(2);
	});

	it('does not wait for a check-now budget (next_allowed_at) and explains when to retry', async () => {
		const ctx = createContext({
			responder: () => ({
				statusCode: 429,
				headers: { 'retry-after': '1800' },
				body: {
					error: {
						code: 'rate_limited',
						message: 'Run-now budget for this monitor is used up',
						next_allowed_at: '2026-12-04T22:00:00.000Z',
					},
				},
			}),
		});
		const error = await watchForApiRequest
			.call(ctx as Any, 'POST', '/monitors/x/check-now')
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).message).toBe('Run-now budget for this monitor is used up');
		expect((error as NodeApiError).description).toContain('2026-12-04T22:00:00.000Z');
		expect(ctx.requests).toHaveLength(1);
	});

	it('gives up after the retry budget', async () => {
		const ctx = createContext({
			responder: () => ({ statusCode: 429, headers: { 'retry-after': '0' }, body: { error: { code: 'rate_limited', message: 'Too many requests' } } }),
		});
		const error = await watchForApiRequest.call(ctx as Any, 'GET', '/monitors').catch((e: unknown) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).httpCode).toBe('429');
		expect(ctx.requests).toHaveLength(4);
	});

	it('surfaces the API validation message and a fix hint', async () => {
		const ctx = createContext({
			responder: () => ({
				statusCode: 400,
				body: { error: { code: 'invalid_request', message: 'config.method: must be one of GET, POST, PUT' } },
			}),
		});
		const error = (await watchForApiRequest
			.call(ctx as Any, 'POST', '/monitors', {}, undefined, { itemIndex: 2 })
			.catch((e: unknown) => e)) as NodeApiError;
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('config.method: must be one of GET, POST, PUT');
		expect(error.description).toContain('Correct the field');
		expect(error.httpCode).toBe('400');
	});

	it('tells the user where API keys live on 401', async () => {
		const ctx = createContext({
			responder: () => ({ statusCode: 401, body: { error: { code: 'unauthorized', message: 'Invalid API key' } } }),
		});
		const error = (await watchForApiRequest.call(ctx as Any, 'GET', '/me').catch((e: unknown) => e)) as NodeApiError;
		expect(error.message).toBe('Invalid API key');
		expect(error.description).toContain('Settings → API keys');
	});

	it('handles a non-JSON error body', async () => {
		const ctx = createContext({ responder: () => ({ statusCode: 502, body: 'Bad Gateway' }) });
		const error = (await watchForApiRequest.call(ctx as Any, 'GET', '/me').catch((e: unknown) => e)) as NodeApiError;
		expect(error.message).toBe('Bad Gateway');
		expect(error.description).toContain('Try again');
	});
});

describe('retryAfterSeconds', () => {
	it('reads seconds, HTTP dates and the RateLimit-Reset fallback', () => {
		expect(retryAfterSeconds({ 'Retry-After': '7' }, 0)).toBe(7);
		const inTen = new Date(Date.now() + 10_000).toUTCString();
		expect(retryAfterSeconds({ 'retry-after': inTen }, 0)).toBeGreaterThanOrEqual(8);
		expect(retryAfterSeconds({ 'ratelimit-reset': '12' }, 0)).toBe(12);
		expect(retryAfterSeconds({}, 3)).toBe(8);
	});
});

describe('watchForApiRequestAllItems', () => {
	const pages: Record<string, { data: object[]; has_more: boolean; next_cursor: string | null }> = {
		start: { data: [{ id: 1 }, { id: 2 }], has_more: true, next_cursor: 'c2' },
		c2: { data: [{ id: 3 }, { id: 4 }], has_more: true, next_cursor: 'c3' },
		c3: { data: [{ id: 5 }], has_more: false, next_cursor: null },
	};
	const responder = (request: { qs: Record<string, unknown> }) => ({
		body: pages[(request.qs.cursor as string) ?? 'start'],
	});

	it('follows next_cursor until has_more is false', async () => {
		const ctx = createContext({ responder });
		const rows = await watchForApiRequestAllItems.call(ctx as Any, '/monitors', { status: 'down' });
		expect(rows.map((row) => row.id)).toEqual([1, 2, 3, 4, 5]);
		expect(ctx.requests.map((r) => r.qs.cursor)).toEqual([undefined, 'c2', 'c3']);
		expect(ctx.requests[0].qs).toMatchObject({ status: 'down', limit: 100 });
	});

	it('stops at the limit and asks only for what is left', async () => {
		const ctx = createContext({ responder });
		const rows = await watchForApiRequestAllItems.call(ctx as Any, '/monitors', {}, 3);
		expect(rows.map((row) => row.id)).toEqual([1, 2, 3]);
		expect(ctx.requests.map((r) => r.qs.limit)).toEqual([3, 1]);
	});

	it('stops paging when stopWhen matches', async () => {
		const ctx = createContext({ responder });
		const rows = await watchForApiRequestAllItems.call(ctx as Any, '/incidents', {}, undefined, {
			stopWhen: (row) => Number(row.id) >= 3,
		});
		expect(rows.map((row) => row.id)).toEqual([1, 2]);
		expect(ctx.requests).toHaveLength(2);
	});
});

describe('base URL safety', () => {
	it('refuses a plain-http base URL so the key is never sent unencrypted', async () => {
		const ctx = createContext({ credentials: { apiKey: 'k', baseUrl: 'http://watchfor.io/api/v1' } });
		const error = await watchForApiRequest.call(ctx as Any, 'GET', '/me').catch((e: unknown) => e);
		expect((error as Error).message).toBe('The Base URL must start with https://');
		expect(ctx.requests).toHaveLength(0);
	});

	it('allows plain http on loopback for local test setups', async () => {
		const ctx = createContext({ credentials: { apiKey: 'k', baseUrl: 'http://127.0.0.1:4010/api/v1' } });
		await watchForApiRequest.call(ctx as Any, 'GET', '/me');
		expect(ctx.requests[0].baseURL).toBe('http://127.0.0.1:4010/api/v1');
	});

	it('points at the Base URL when the answer is not a WatchFor error (missing /api/v1)', async () => {
		const ctx = createContext({
			credentials: { apiKey: 'k', baseUrl: 'https://watchfor.io' },
			responder: () => ({ statusCode: 404, body: '<!DOCTYPE html><html>' + 'x'.repeat(600) + '</html>' }),
		});
		const error = (await watchForApiRequest.call(ctx as Any, 'GET', '/monitors').catch((e: unknown) => e)) as NodeApiError;
		expect(error.description).toContain('/api/v1');
		expect(error.description).not.toContain('Check the ID');
	});
});
