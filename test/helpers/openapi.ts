import { expect } from 'vitest';
import rawSpec from '../fixtures/openapi.json';
import type { RecordedRequest } from './context';

type Schema = {
	$ref?: string;
	type?: string | string[];
	enum?: unknown[];
	items?: Schema;
	properties?: Record<string, Schema>;
	required?: string[];
	allOf?: Schema[];
	oneOf?: Schema[];
	anyOf?: Schema[];
};

interface Operation {
	parameters?: Array<{ $ref?: string; name?: string; in?: string; schema?: Schema }>;
	requestBody?: { $ref?: string; content?: Record<string, { schema?: Schema }> };
}

export interface OpenApiDocument {
	paths: Record<string, Record<string, Operation>>;
	components: Record<string, Record<string, unknown>>;
}

/**
 * Builds a checker for one OpenAPI document. The default export below uses the vendored copy
 * (test/fixtures/openapi.json); the contract test builds one from the live spec.
 */
export function createSpecChecker(spec: OpenApiDocument): (request: RecordedRequest) => void {

	function resolve<T>(node: T & { $ref?: string }): T {
		if (!node || !node.$ref) return node;
		const target = node.$ref
			.replace(/^#\//, '')
			.split('/')
			.reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], spec);
		return resolve(target as T & { $ref?: string });
	}

	// Literal segments win over templated ones (/incidents/stats before /incidents/{id}).
	const routes = Object.entries(spec.paths)
		.map(([path, methods]) => ({
			path,
			params: (path.match(/\{/g) ?? []).length,
			regex: new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}$`),
			methods,
		}))
		.sort((a, b) => a.params - b.params);

	function objectProperties(schema: Schema): { properties: Record<string, Schema>; required: string[] } {
		const resolved = resolve(schema);
		if (resolved.allOf) {
			return resolved.allOf.map(objectProperties).reduce(
				(acc, part) => ({ properties: { ...acc.properties, ...part.properties }, required: [...acc.required, ...part.required] }),
				{ properties: {}, required: [] as string[] },
			);
		}
		return { properties: resolved.properties ?? {}, required: resolved.required ?? [] };
	}

	/**
	 * Fails when the request's method + path is not in the spec, when a query parameter is not
	 * declared, or when the JSON body has a key the spec does not know or misses a required one.
	 */
	/**
	 * Checks a value against its schema: JSON type (null only where allowed), enum membership and,
	 * for arrays, the item type. Query values arrive as strings or numbers, so numbers and booleans
	 * are compared by their text form there.
	 */
	function checkValue(value: unknown, rawSchema: Schema, where: string, fromQuery: boolean): void {
		const schema = resolve(rawSchema);
		const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
		if (value === null) {
			expect(types.length === 0 || types.includes('null'), `${where}: null is not allowed`).toBe(true);
			return;
		}
		if (types.length) {
			const actual = Array.isArray(value) ? 'array' : typeof value;
			const ok = types.some((type) => {
				if (fromQuery && typeof value === 'string') {
					if (type === 'integer') return /^-?\d+$/.test(value);
					if (type === 'number') return value.trim() !== '' && !Number.isNaN(Number(value));
					if (type === 'boolean') return value === 'true' || value === 'false';
				}
				if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
				if (type === 'number') return typeof value === 'number';
				if (type === 'object') return actual === 'object';
				return type === actual;
			});
			expect(ok, `${where}: ${JSON.stringify(value)} is not of type ${types.join(' | ')}`).toBe(true);
		}
		if (schema.enum && (typeof value === 'string' || typeof value === 'number')) {
			expect(schema.enum.map(String).includes(String(value)), `${where}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`).toBe(true);
		}
		if (Array.isArray(value) && schema.items) {
			value.forEach((entry, index) => checkValue(entry, schema.items as Schema, `${where}[${index}]`, false));
		}
	}

	function assertMatchesOpenApi(request: RecordedRequest): void {
		const route = routes.find((candidate) => candidate.regex.test(request.url));
		expect(route, `No OpenAPI path matches ${request.method} ${request.url}`).toBeDefined();
		const operation = route!.methods[request.method.toLowerCase()];
		expect(operation, `${request.method} is not defined for ${route!.path}`).toBeDefined();

		const queryParameters = new Map(
			[...(operation.parameters ?? []), ...((route!.methods.parameters as unknown as Operation['parameters']) ?? [])]
				.map((parameter) => resolve(parameter))
				.filter((parameter) => parameter.in === 'query')
				.map((parameter) => [parameter.name as string, parameter.schema ?? {}] as const),
		);
		for (const [key, value] of Object.entries(request.qs)) {
			expect(queryParameters.has(key), `Query parameter "${key}" is not declared for ${request.method} ${route!.path}`).toBe(true);
			checkValue(value, queryParameters.get(key)!, `query ${key} of ${request.method} ${route!.path}`, true);
		}

		if (request.body !== undefined) {
			const requestBody = operation.requestBody ? resolve(operation.requestBody) : undefined;
			expect(requestBody, `${request.method} ${route!.path} takes no body`).toBeDefined();
			const schema = requestBody!.content?.['application/json']?.schema;
			expect(schema, `${request.method} ${route!.path} has no JSON body schema`).toBeDefined();
			const { properties, required } = objectProperties(schema!);
			const body = request.body as Record<string, unknown>;
			for (const [key, value] of Object.entries(body)) {
				expect(key in properties, `Body field "${key}" is not in the schema of ${request.method} ${route!.path}`).toBe(true);
				checkValue(value, properties[key], `body ${key} of ${request.method} ${route!.path}`, false);
			}
			for (const key of required) {
				expect(key in body, `Required body field "${key}" missing for ${request.method} ${route!.path}`).toBe(true);
			}
		}
	}
	return assertMatchesOpenApi;
}

// The fixture is a copy of https://watchfor.io/openapi.json. Refresh it when the API changes.
export const assertMatchesOpenApi = createSpecChecker(rawSpec as unknown as OpenApiDocument);
