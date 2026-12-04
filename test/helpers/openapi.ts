import { expect } from 'vitest';
import rawSpec from '../fixtures/openapi.json';
import type { RecordedRequest } from './context';

type Schema = {
	$ref?: string;
	type?: string | string[];
	properties?: Record<string, Schema>;
	required?: string[];
	allOf?: Schema[];
	oneOf?: Schema[];
	anyOf?: Schema[];
};

interface Operation {
	parameters?: Array<{ $ref?: string; name?: string; in?: string }>;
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
	function assertMatchesOpenApi(request: RecordedRequest): void {
		const route = routes.find((candidate) => candidate.regex.test(request.url));
		expect(route, `No OpenAPI path matches ${request.method} ${request.url}`).toBeDefined();
		const operation = route!.methods[request.method.toLowerCase()];
		expect(operation, `${request.method} is not defined for ${route!.path}`).toBeDefined();

		const declaredQuery = new Set(
			[...(operation.parameters ?? []), ...((route!.methods.parameters as unknown as Operation['parameters']) ?? [])]
				.map((parameter) => resolve(parameter))
				.filter((parameter) => parameter.in === 'query')
				.map((parameter) => parameter.name),
		);
		for (const key of Object.keys(request.qs)) {
			expect(declaredQuery.has(key), `Query parameter "${key}" is not declared for ${request.method} ${route!.path}`).toBe(true);
		}

		if (request.body !== undefined) {
			const requestBody = operation.requestBody ? resolve(operation.requestBody) : undefined;
			expect(requestBody, `${request.method} ${route!.path} takes no body`).toBeDefined();
			const schema = requestBody!.content?.['application/json']?.schema;
			expect(schema, `${request.method} ${route!.path} has no JSON body schema`).toBeDefined();
			const { properties, required } = objectProperties(schema!);
			const body = request.body as Record<string, unknown>;
			for (const key of Object.keys(body)) {
				expect(key in properties, `Body field "${key}" is not in the schema of ${request.method} ${route!.path}`).toBe(true);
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
