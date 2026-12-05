import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';

export type WatchForContext =
	| IExecuteFunctions
	| ILoadOptionsFunctions
	| IPollFunctions
	| IHookFunctions;

export const CREDENTIAL_NAME = 'watchForApi';
export const DEFAULT_BASE_URL = 'https://watchfor.io/api/v1';

/** How often a request that got 429 is retried before giving up. */
export const MAX_RATE_LIMIT_RETRIES = 3;
/** Longest Retry-After the node waits out by itself. Longer waits fail fast with the reason. */
export const MAX_RETRY_WAIT_SECONDS = 60;
/** Page size for cursor pagination (the API maximum). */
export const PAGE_SIZE = 100;

export interface WatchForRequestOptions {
	/** Sent as the Idempotency-Key header so a retried POST is not applied twice. */
	idempotencyKey?: string;
	/** Item index for error messages. */
	itemIndex?: number;
	/** Return { body, headers, statusCode } instead of only the body. */
	fullResponse?: boolean;
}

interface ApiErrorBody {
	error?: {
		code?: string;
		message?: string;
		next_allowed_at?: string;
		[key: string]: unknown;
	};
}

const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i;

/**
 * The API address from the credential. Plain http is refused (the API key would travel in clear
 * text) except on loopback, which local test setups use.
 */
export async function getBaseUrl(this: WatchForContext): Promise<string> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const configured = typeof credentials.baseUrl === 'string' ? credentials.baseUrl.trim() : '';
	const baseUrl = (configured || DEFAULT_BASE_URL).replace(/\/+$/, '');
	if (!/^https:\/\//i.test(baseUrl) && !LOOPBACK.test(baseUrl)) {
		throw new NodeOperationError(this.getNode(), 'The Base URL must start with https://', {
			description: `The credential's Base URL is "${baseUrl}". Use ${DEFAULT_BASE_URL} unless you were given another https address; over plain http the API key would be sent unencrypted.`,
		});
	}
	return baseUrl;
}

function headerValue(headers: IDataObject | undefined, name: string): string | undefined {
	if (!headers) return undefined;
	const wanted = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === wanted) {
			if (Array.isArray(value)) return String(value[0]);
			return value === undefined || value === null ? undefined : String(value);
		}
	}
	return undefined;
}

/**
 * Seconds to wait before retrying a 429. Uses Retry-After (seconds or HTTP date),
 * then the RateLimit-Reset header, then a short exponential fallback.
 */
export function retryAfterSeconds(headers: IDataObject | undefined, attempt: number): number {
	const retryAfter = headerValue(headers, 'retry-after');
	if (retryAfter !== undefined) {
		const seconds = Number(retryAfter);
		if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
		const date = Date.parse(retryAfter);
		if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
	}
	const reset = Number(headerValue(headers, 'ratelimit-reset') ?? headerValue(headers, 'x-ratelimit-reset'));
	if (Number.isFinite(reset) && reset > 0 && reset <= MAX_RETRY_WAIT_SECONDS) return Math.ceil(reset);
	return Math.min(2 ** attempt, MAX_RETRY_WAIT_SECONDS);
}

const HINTS: Record<string, string> = {
	unauthorized:
		'Check the API key in the WatchFor credential. Keys are created under Settings → API keys in WatchFor; a revoked or expired key stops working at once.',
	forbidden:
		'Write operations need an API key with the write scope, and some features depend on your plan (see https://watchfor.io/pricing). The message above names what is missing.',
	not_found:
		'Check the ID. A key only sees its own organization, so IDs from another organization are not found.',
	invalid_request: 'Correct the field named in the message and run the node again.',
	conflict: 'The current state of the object does not allow this change. The message above says why.',
	rate_limited:
		'WatchFor limits API requests per minute by plan. Run fewer items at once, add a Wait node, or try again later.',
	payload_too_large: 'Send a smaller request body (the API accepts up to 256 KiB).',
	internal_error: 'WatchFor could not complete the request. Try again in a moment.',
};

/** Turns a WatchFor error envelope into an n8n error with the API's own message and a fix hint. */
export function buildApiError(
	context: WatchForContext,
	statusCode: number,
	body: unknown,
	headers: IDataObject | undefined,
	itemIndex?: number,
	endpoint = '',
): NodeApiError {
	const envelope = (typeof body === 'object' && body !== null ? body : {}) as ApiErrorBody;
	const code =
		envelope.error?.code ??
		(statusCode === 401
			? 'unauthorized'
			: statusCode === 403
				? 'forbidden'
				: statusCode === 404
					? 'not_found'
					: statusCode === 409
						? 'conflict'
						: statusCode === 429
							? 'rate_limited'
							: statusCode >= 500
								? 'internal_error'
								: 'invalid_request');
	const apiMessage =
		envelope.error?.message ??
		(typeof body === 'string' && body.length > 0 && body.length < 500
			? body
			: `WatchFor answered with HTTP ${statusCode}`);

	let hint = HINTS[code] ?? '';
	if (statusCode === 404 && !envelope.error) {
		// Not a WatchFor answer: usually a Base URL without /api/v1.
		hint = `WatchFor did not recognise the address. Check the Base URL in the credential: it should end with /api/v1 (${DEFAULT_BASE_URL}).`;
	}
	if (code === 'conflict' && /^\/maintenance-windows\/[^/]+\/complete$/.test(endpoint)) {
		hint =
			'Only a running window can be ended now. A window planned for later, switched off or already over is refused and left unchanged; the message above says which. Maintenance Window → Get shows its state. To cancel a planned window, use Delete, or Update with Enabled off.';
	}
	const isLiveCheck = endpoint.startsWith('/diagnostics/');
	if (isLiveCheck && code === 'forbidden') {
		hint =
			'Your plan does not include this live check or choosing its location. Set Location to Automatic, or see https://watchfor.io/pricing.';
	}
	if (isLiveCheck && code === 'rate_limited') {
		// Live checks have their own hourly allowance per check and a cap on distinct targets.
		hint = `This live check's hourly allowance, or the hourly limit on distinct targets, is used up (about ${retryAfterSeconds(headers, 0)} seconds until it frees up). Diagnostic → Get Many shows what is left per check. In loops, use fewer targets per hour or add a Wait node.`;
	} else if (code === 'rate_limited') {
		const wait = retryAfterSeconds(headers, 0);
		const nextAllowed = envelope.error?.next_allowed_at;
		hint = nextAllowed
			? `Next attempt allowed at ${nextAllowed}. ${hint}`
			: `Retry after about ${wait} seconds. ${hint}`;
	}

	const errorResponse: JsonObject = {
		...(envelope as JsonObject),
		httpCode: String(statusCode),
	};

	return new NodeApiError(context.getNode(), errorResponse, {
		message: apiMessage,
		description: hint,
		httpCode: String(statusCode),
		itemIndex,
	});
}

/**
 * Calls the WatchFor REST API with the node's credential.
 * Retries 429 responses after Retry-After (up to MAX_RATE_LIMIT_RETRIES, waits up to
 * MAX_RETRY_WAIT_SECONDS) and turns error envelopes into readable n8n errors.
 */
export async function watchForApiRequest(
	this: WatchForContext,
	method: IHttpRequestMethods,
	endpoint: string,
	body?: IDataObject | IDataObject[],
	qs?: IDataObject,
	options: WatchForRequestOptions = {},
): Promise<IDataObject> {
	const baseURL = await getBaseUrl.call(this);

	const query: IDataObject = {};
	for (const [key, value] of Object.entries(qs ?? {})) {
		if (value === undefined || value === null || value === '') continue;
		query[key] = value;
	}

	const headers: IDataObject = { Accept: 'application/json' };
	if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

	const requestOptions: IHttpRequestOptions = {
		method,
		baseURL,
		url: endpoint,
		qs: query,
		headers,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (body !== undefined && method !== 'GET' && method !== 'DELETE') {
		requestOptions.body = body;
	}

	for (let attempt = 0; ; attempt++) {
		const response = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_NAME,
			requestOptions,
		)) as IN8nHttpFullResponse;

		const statusCode = response.statusCode ?? 0;
		const responseHeaders = (response.headers ?? {}) as IDataObject;

		if (statusCode === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
			const wait = retryAfterSeconds(responseHeaders, attempt);
			const envelope = response.body as ApiErrorBody | undefined;
			// A check-now budget (next_allowed_at) or a long window will not clear in time: fail fast.
			if (wait <= MAX_RETRY_WAIT_SECONDS && !envelope?.error?.next_allowed_at) {
				await sleep(wait * 1000 + Math.floor(Math.random() * 250));
				continue;
			}
		}

		if (statusCode >= 400 || statusCode === 0) {
			throw buildApiError(this, statusCode, response.body, responseHeaders, options.itemIndex, endpoint);
		}

		if (options.fullResponse) {
			return { body: response.body as IDataObject, headers: responseHeaders, statusCode };
		}
		return (response.body ?? {}) as IDataObject;
	}
}

/**
 * Follows next_cursor until has_more is false or `limit` rows are collected.
 * `maxPages` guards polling code against unbounded loops.
 */
export async function watchForApiRequestAllItems(
	this: WatchForContext,
	endpoint: string,
	qs: IDataObject = {},
	limit?: number,
	options: { itemIndex?: number; maxPages?: number; stopWhen?: (row: IDataObject) => boolean } = {},
): Promise<IDataObject[]> {
	const rows: IDataObject[] = [];
	let cursor: string | undefined;
	let pages = 0;

	do {
		const remaining = limit === undefined ? PAGE_SIZE : limit - rows.length;
		const pageSize = Math.max(1, Math.min(PAGE_SIZE, remaining));
		const response = (await watchForApiRequest.call(
			this,
			'GET',
			endpoint,
			undefined,
			{ ...qs, limit: pageSize, cursor },
			{ itemIndex: options.itemIndex },
		)) as { data?: IDataObject[]; has_more?: boolean; next_cursor?: string | null };

		const data = Array.isArray(response?.data) ? response.data : [];
		let stop = false;
		for (const row of data) {
			if (options.stopWhen?.(row)) {
				stop = true;
				break;
			}
			rows.push(row);
			if (limit !== undefined && rows.length >= limit) break;
		}
		pages++;
		cursor = !stop && response?.has_more && response.next_cursor ? response.next_cursor : undefined;
		if (options.maxPages !== undefined && pages >= options.maxPages) break;
	} while (cursor && (limit === undefined || rows.length < limit));

	return rows;
}
