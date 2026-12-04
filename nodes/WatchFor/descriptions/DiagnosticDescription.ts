import type { INodeProperties } from 'n8n-workflow';
import { idempotencyField, notice, show, simplifyField } from './common';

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
					'Investigate a website or host in one call: DNS, propagation, TLS grade, HTTP headers and ping from up to three regions, with one verdict',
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
					'Run one live check (DNS lookup, ping, traceroute, SSL, port, HTTP headers, blacklist and more) against any public target from a WatchFor probe location',
				action: 'Run a diagnostic',
			},
		],
		default: 'run',
	},
];

export const diagnosticFields: INodeProperties[] = [
	notice(
		R,
		['run', 'diagnoseTarget'],
		'diagnosticNotice',
		'Live checks send real traffic from WatchFor probe IPs and spend your plan\'s hourly allowance per check (Get Many shows what is left). A check that runs and finds a problem returns success: false; only checks that could not run stop the node.',
	),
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
	{
		displayName: 'Location Name or ID',
		name: 'locationId',
		type: 'options',
		default: '',
		typeOptions: { loadOptionsMethod: 'getLocationsWithAuto' },
		description:
			'Where to run the check from. Automatic picks a location for you. Pinning a location depends on your plan. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['run']),
	},
	{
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
		displayOptions: show(R, ['run']),
	},
	{
		displayName: 'Options (JSON)',
		name: 'optionsJson',
		type: 'json',
		default: '{}',
		description:
			'Check options as JSON, merged over the options above. Use this when the check comes from an expression, e.g. {"recordType": "MX"}.',
		displayOptions: show(R, ['run']),
	},
	{
		displayName: 'Max Locations',
		name: 'maxLocations',
		type: 'number',
		default: 3,
		typeOptions: { minValue: 1, maxValue: 3 },
		description: 'Run ping from up to this many regions',
		displayOptions: show(R, ['diagnoseTarget']),
	},
	{
		displayName: 'Location Names or IDs',
		name: 'locationIds',
		type: 'multiOptions',
		default: [],
		typeOptions: { loadOptionsMethod: 'getLocations' },
		description:
			'Optional. Pick the locations yourself instead of letting WatchFor spread them over regions. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['diagnoseTarget']),
	},
	notice(
		R,
		['diagnoseTarget'],
		'diagnoseTargetNotice',
		'Diagnose Target needs a plan that can pick locations. Each underlying check spends its own allowance; a check your plan blocks comes back as "skipped" instead of failing the call.',
	),
	simplifyField(R, ['getAll', 'run', 'diagnoseTarget']),
	idempotencyField(R, ['run', 'diagnoseTarget']),
];
