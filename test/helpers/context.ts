import type {
	IDataObject,
	IHttpRequestOptions,
	INode,
	INodeExecutionData,
} from 'n8n-workflow';

export interface RecordedRequest {
	method: string;
	url: string;
	baseURL?: string;
	qs: IDataObject;
	body?: unknown;
	headers: IDataObject;
}

export interface FakeResponse {
	statusCode?: number;
	body?: unknown;
	headers?: IDataObject;
}

export type Responder = (request: RecordedRequest) => FakeResponse | Promise<FakeResponse>;

export const TEST_NODE: INode = {
	id: 'test-node',
	name: 'WatchFor',
	type: 'n8n-nodes-watchfor.watchFor',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

function getPath(source: IDataObject, path: string): unknown {
	return path.split('.').reduce<unknown>((value, key) => {
		if (value && typeof value === 'object') return (value as IDataObject)[key];
		return undefined;
	}, source);
}

interface ContextOptions {
	params?: IDataObject | IDataObject[];
	items?: INodeExecutionData[];
	responder?: Responder;
	credentials?: IDataObject;
	continueOnFail?: boolean;
	mode?: 'manual' | 'trigger';
	staticData?: IDataObject;
	/** Node version the parameters belong to (saved workflows keep theirs). Defaults to 1. */
	typeVersion?: number;
}

/**
 * Minimal stand-in for IExecuteFunctions / IPollFunctions / ILoadOptionsFunctions.
 * Parameters are a flat object (or one object per item); resource locators are given as
 * { mode, value } like n8n stores them.
 */
export function createContext(options: ContextOptions = {}) {
	const requests: RecordedRequest[] = [];
	const items = options.items ?? [{ json: {} }];
	const paramsFor = (itemIndex: number): IDataObject => {
		if (Array.isArray(options.params)) return options.params[itemIndex] ?? options.params[0] ?? {};
		return options.params ?? {};
	};
	const staticData = options.staticData ?? {};
	const responder: Responder = options.responder ?? (() => ({ statusCode: 200, body: {} }));

	function readParameter(name: string, itemIndex: number, fallback: unknown, extractValue?: boolean): unknown {
		const params = paramsFor(itemIndex);
		const value = getPath(params, name);
		if (value === undefined) {
			if (fallback !== undefined) return fallback;
			throw new Error(`Could not get parameter "${name}"`);
		}
		if (extractValue && value && typeof value === 'object' && 'value' in (value as IDataObject)) {
			return (value as IDataObject).value;
		}
		return value;
	}

	const context = {
		requests,
		staticData,
		getNode: () => ({ ...TEST_NODE, typeVersion: options.typeVersion ?? TEST_NODE.typeVersion }),
		getInputData: () => items,
		continueOnFail: () => options.continueOnFail ?? false,
		getMode: () => options.mode ?? 'trigger',
		getWorkflowStaticData: () => staticData,
		getCredentials: async () =>
			options.credentials ?? { apiKey: 'wf_live_test', baseUrl: 'https://watchfor.example/api/v1/' },
		getNodeParameter(
			name: string,
			itemIndexOrFallback?: number | unknown,
			fallbackOrOptions?: unknown,
			maybeOptions?: { extractValue?: boolean },
		): unknown {
			// Execute functions: (name, itemIndex, fallback?, options?)
			// Poll functions:    (name, fallback?, options?)
			if (typeof itemIndexOrFallback === 'number') {
				const opts = (maybeOptions ?? (typeof fallbackOrOptions === 'object' ? fallbackOrOptions : undefined)) as
					| { extractValue?: boolean }
					| undefined;
				const isOptionsArg =
					fallbackOrOptions !== null &&
					typeof fallbackOrOptions === 'object' &&
					'extractValue' in (fallbackOrOptions as IDataObject);
				return readParameter(
					name,
					itemIndexOrFallback,
					isOptionsArg ? undefined : fallbackOrOptions,
					maybeOptions?.extractValue ?? opts?.extractValue,
				);
			}
			return readParameter(name, 0, itemIndexOrFallback);
		},
		getCurrentNodeParameter(name: string, opts?: { extractValue?: boolean }): unknown {
			try {
				return readParameter(name, 0, undefined, opts?.extractValue);
			} catch {
				return undefined;
			}
		},
		helpers: {
			async httpRequestWithAuthentication(_credentialType: string, request: IHttpRequestOptions) {
				const recorded: RecordedRequest = {
					method: String(request.method ?? 'GET'),
					url: String(request.url),
					baseURL: request.baseURL,
					qs: (request.qs ?? {}) as IDataObject,
					body: request.body,
					headers: (request.headers ?? {}) as IDataObject,
				};
				requests.push(recorded);
				const response = await responder(recorded);
				return {
					statusCode: response.statusCode ?? 200,
					body: response.body ?? {},
					headers: response.headers ?? {},
				};
			},
			returnJsonArray(data: IDataObject | IDataObject[]) {
				return (Array.isArray(data) ? data : [data]).map((json) => ({ json }));
			},
		},
	};
	return context;
}

export type TestContext = ReturnType<typeof createContext>;
