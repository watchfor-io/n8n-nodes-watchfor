import type { INodeProperties } from 'n8n-workflow';

type Show = { resource: string[]; operation: string[]; '@version'?: DisplayCondition[] };
type DisplayCondition = number | { _cnd: { gte: number } };

/**
 * Node versions. Version 1 kept some optional parameters at the top level of the form; from
 * version 2 they sit in an Options, Additional Fields or Filters collection. Saved workflows keep
 * the version they were built with, so version 1 parameters stay, shown only for version 1.
 */
export const VERSION_1: DisplayCondition[] = [1];
export const FROM_VERSION_2: DisplayCondition[] = [{ _cnd: { gte: 2 } }];

export const DASHBOARD_URL = 'https://watchfor.io/dashboard/organization';
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

function show(resource: string, operation: string[]): { show: Show } {
	return { show: { resource: [resource], operation } };
}

/** Shown in node version 1 only: the parameter moved into a collection in version 2. */
function showV1(resource: string, operation: string[]): { show: Show } {
	return { show: { resource: [resource], operation, '@version': VERSION_1 } };
}

/** Shown from node version 2. */
function showV2(resource: string, operation: string[]): { show: Show } {
	return { show: { resource: [resource], operation, '@version': FROM_VERSION_2 } };
}

interface LocatorConfig {
	resource: string;
	operation: string[];
	name: string;
	displayName: string;
	description: string;
	searchListMethod: string;
	/** Dashboard path segment for the "By URL" mode, e.g. "monitors". */
	urlPath?: string;
	numeric?: boolean;
	example: string;
	required?: boolean;
}

function locator(config: LocatorConfig): INodeProperties {
	const idPattern = config.numeric ? '\\d+' : UUID;
	const idRegex = config.numeric ? '^#?\\d+$' : `^${UUID}$`;
	const idError = config.numeric
		? `Enter a numeric ID, e.g. ${config.example}`
		: `Enter a UUID, e.g. ${config.example}`;
	const base = {
		displayName: config.displayName,
		name: config.name,
		type: 'resourceLocator' as const,
		default: { mode: 'list', value: '' },
		required: config.required ?? true,
		description: config.description,
		displayOptions: show(config.resource, config.operation),
	};
	if (config.urlPath) {
		const path = config.urlPath;
		return {
			...base,
			modes: [
				{
					displayName: 'From List',
					name: 'list',
					type: 'list',
					typeOptions: { searchListMethod: config.searchListMethod, searchable: true },
				},
				{
					displayName: 'By URL',
					name: 'url',
					type: 'string',
					placeholder: `e.g. ${DASHBOARD_URL}/${path}/${config.example}`,
					validation: [
						{
							type: 'regex',
							properties: {
								regex: `^https?://[^/]+/dashboard/organization/${path}/${idPattern}.*`,
								errorMessage: `Paste a WatchFor dashboard URL that contains /dashboard/organization/${path}/…`,
							},
						},
					],
					extractValue: { type: 'regex', regex: `/dashboard/organization/${path}/(${idPattern})` },
				},
				{
					displayName: 'ID',
					name: 'id',
					type: 'string',
					placeholder: `e.g. ${config.example}`,
					validation: [{ type: 'regex', properties: { regex: idRegex, errorMessage: idError } }],
				},
			],
		};
	}
	return {
		...base,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: config.searchListMethod, searchable: true },
			},
			{
				displayName: 'ID',
				name: 'id',
				type: 'string',
				placeholder: `e.g. ${config.example}`,
				validation: [{ type: 'regex', properties: { regex: idRegex, errorMessage: idError } }],
			},
		],
	};
}

interface LocatorOptions {
	name?: string;
	displayName?: string;
	description?: string;
	required?: boolean;
}

export function monitorLocator(resource: string, operation: string[], options: LocatorOptions = {}): INodeProperties {
	return locator({
		resource,
		operation,
		name: options.name ?? 'monitorId',
		displayName: options.displayName ?? 'Monitor',
		description: options.description ?? 'The monitor to use',
		required: options.required,
		searchListMethod: 'searchMonitors',
		urlPath: 'monitors',
		example: '23f2c5a9-fa90-4fdd-be34-168964174104',
	});
}

export function incidentLocator(resource: string, operation: string[]): INodeProperties {
	return locator({
		resource,
		operation,
		name: 'incidentId',
		displayName: 'Incident',
		description: 'The incident to use. Incident IDs are numbers.',
		searchListMethod: 'searchIncidents',
		urlPath: 'incidents',
		numeric: true,
		example: '4743',
	});
}

export function statusPageLocator(resource: string, operation: string[]): INodeProperties {
	return locator({
		resource,
		operation,
		name: 'statusPageId',
		displayName: 'Status Page',
		description: 'The status page to use',
		searchListMethod: 'searchStatusPages',
		urlPath: 'status-pages',
		example: '0d1f6d44-ca81-45c9-a7a9-330cfe084d70',
	});
}

export function hostLocator(resource: string, operation: string[]): INodeProperties {
	return locator({
		resource,
		operation,
		name: 'hostId',
		displayName: 'Host',
		description: 'The host (a server running the WatchFor agent) to use',
		searchListMethod: 'searchHosts',
		urlPath: 'hosts',
		example: '5aa356ca-ab6c-4847-8a9b-1f880fb741a7',
	});
}

export function simpleLocator(
	resource: string,
	operation: string[],
	name: string,
	displayName: string,
	searchListMethod: string,
	description: string,
): INodeProperties {
	return locator({
		resource,
		operation,
		name,
		displayName,
		description,
		searchListMethod,
		example: '6a761e5b-0082-4620-98a4-174306e4fb3f',
	});
}

export function returnAllAndLimit(resource: string, operation: string[]): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: show(resource, operation),
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			default: 50,
			typeOptions: { minValue: 1 },
			description: 'Max number of results to return',
			displayOptions: { show: { resource: [resource], operation, returnAll: [false] } },
		},
	];
}

export function simplifyField(resource: string, operation: string[]): INodeProperties {
	return {
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description: 'Whether to return a simplified version of the response instead of the raw data',
		displayOptions: show(resource, operation),
	};
}

/** Idempotency key as an option inside an Additional Fields collection. */
export function idempotencyOption(): INodeProperties {
	return {
		displayName: 'Idempotency Key',
		name: 'idempotencyKey',
		type: 'string',
		default: '',
		placeholder: 'e.g. deploy-2026-12-04-api',
		description:
			"Makes a retry safe: the same key within 24 hours replays the first response instead of acting twice. Use a key that is unique per item, e.g. an expression that adds the item's name to a prefix; one fixed key for several items replays the first item's result or is refused (409) when the bodies differ.",
	};
}

/** Idempotency key as a top-level parameter: node version 1 only. */
export function idempotencyField(resource: string, operation: string[]): INodeProperties {
	return {
		...idempotencyOption(),
		description: `Optional. ${idempotencyOption().description}`,
		displayOptions: showV1(resource, operation),
	};
}

interface CollectionConfig {
	name?: string;
	displayName?: string;
	placeholder?: string;
}

/**
 * An Options collection (node version 2) for optional parameters of the given operations.
 * Options are sorted by display name, as the n8n lint expects.
 */
export function optionsCollection(
	resource: string,
	operation: string[],
	options: INodeProperties[],
	config: CollectionConfig = {},
): INodeProperties {
	return {
		displayName: config.displayName ?? 'Options',
		name: config.name ?? 'options',
		type: 'collection',
		placeholder: config.placeholder ?? 'Add Option',
		default: {},
		displayOptions: showV2(resource, operation),
		options: [...options].sort((a, b) => a.displayName.localeCompare(b.displayName)),
	};
}

export function notice(resource: string, operation: string[], name: string, text: string): INodeProperties {
	return {
		displayName: text,
		name,
		type: 'notice',
		default: '',
		displayOptions: show(resource, operation),
	};
}

export { show, showV1, showV2 };
