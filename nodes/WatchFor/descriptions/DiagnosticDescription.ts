import type { INodeProperties } from 'n8n-workflow';
import { idempotencyField, idempotencyOption, optionsCollection, show, showV1, showV2, simplifyField } from './common';

const R = 'diagnostic';

export const diagnosticOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [R] } },
		options: [
			{
				name: 'Diagnose Target',
				value: 'diagnoseTarget',
				description:
					'Investigate a website or host in one call: DNS, propagation, TLS grade, HTTP headers and ping from up to three regions, with one verdict. Needs a plan that can pick locations; each check spends its own hourly allowance, and a check the plan blocks comes back as skipped.',
				action: 'Diagnose a target',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description:
					'List the live checks WatchFor can run, the question each answers, its options and your remaining hourly allowance',
				action: 'Get many diagnostics',
			},
			{
				name: 'Run',
				value: 'run',
				description:
					'Run one live check (DNS lookup, ping, traceroute, SSL, port, HTTP headers, blacklist and more) against any public target from a WatchFor probe location. Sends real traffic from WatchFor probe IPs and spends the hourly allowance of that check (Get Many shows what is left). A check that runs and finds a problem returns success: false.',
				action: 'Run a diagnostic',
			},
		],
		default: 'run',
	},
];

const location: INodeProperties = {
	displayName: 'Location Name or ID',
	name: 'locationId',
	type: 'options',
	default: '',
	typeOptions: { loadOptionsMethod: 'getLocationsWithAuto' },
	description:
		'Where to run the check from. Automatic picks a location for you. Pinning a location depends on your plan. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const maxLocations: INodeProperties = {
	displayName: 'Max Locations',
	name: 'maxLocations',
	type: 'number',
	default: 3,
	typeOptions: { minValue: 1, maxValue: 3 },
	description: 'Run ping from up to this many regions',
};

const locations: INodeProperties = {
	displayName: 'Location Names or IDs',
	name: 'locationIds',
	type: 'multiOptions',
	default: [],
	typeOptions: { loadOptionsMethod: 'getLocations' },
	description:
		'Pick the locations yourself instead of letting WatchFor spread them over regions. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const checkOptions: INodeProperties = {
	displayName: 'Check Options',
	name: 'options',
	type: 'resourceMapper',
	noDataExpression: true,
	default: { mappingMode: 'defineBelow', value: null },
	typeOptions: {
		loadOptionsDependsOn: ['diagnostic'],
		resourceMapper: {
			resourceMapperMethod: 'getDiagnosticOptionFields',
			mode: 'add',
			valuesLabel: 'Check Options',
			addAllFields: false,
			supportAutoMap: false,
			hideNoDataError: true,
			fieldWords: { singular: 'option', plural: 'options' },
		},
	},
	description:
		'Options of the selected check, such as the DNS record type or the port. Loaded from WatchFor for the selected check.',
};

export const diagnosticFields: INodeProperties[] = [
	{
		displayName: 'Diagnostic Name or ID',
		name: 'diagnostic',
		type: 'options',
		required: true,
		default: 'dns-lookup',
		typeOptions: { loadOptionsMethod: 'getDiagnostics' },
		description:
			'The live check to run. The list comes from WatchFor with your remaining allowance. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['run']),
	},
	{
		displayName: 'Target',
		name: 'target',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. example.com',
		description:
			'A public domain, host, IP or URL, depending on the check. Private and internal addresses are refused.',
		displayOptions: show(R, ['run', 'diagnoseTarget']),
	},
	{ ...location, displayOptions: showV1(R, ['run']) },
	{ ...checkOptions, displayOptions: showV1(R, ['run']) },
	// Version 2 names the mapper checkOptions, so "options" is the Options collection everywhere.
	{ ...checkOptions, name: 'checkOptions', displayOptions: showV2(R, ['run']) },
	{
		displayName: 'Options (JSON)',
		name: 'optionsJson',
		type: 'json',
		default: '{}',
		description:
			'Check options as JSON, merged over the options above. Use this when the check comes from an expression, e.g. {"recordType": "MX"}.',
		displayOptions: showV1(R, ['run']),
	},
	{ ...maxLocations, displayOptions: showV1(R, ['diagnoseTarget']) },
	{
		...locations,
		description: `Optional. ${locations.description}`,
		displayOptions: showV1(R, ['diagnoseTarget']),
	},

	// Version 2: optional parameters in an Options collection.
	optionsCollection(
		R,
		['run'],
		[
			{
				displayName: 'Check Options (JSON)',
				name: 'optionsJson',
				type: 'json',
				default: '{}',
				description:
					'Check options as JSON, merged over Check Options above. Use this when the check comes from an expression, e.g. {"recordType": "MX"}.',
			},
			idempotencyOption(),
			location,
		],
	),
	optionsCollection(R, ['diagnoseTarget'], [idempotencyOption(), locations, maxLocations]),
	simplifyField(R, ['getAll', 'run', 'diagnoseTarget']),
	idempotencyField(R, ['run', 'diagnoseTarget']),
];
