import type { INodeProperties } from 'n8n-workflow';
import {
	FROM_VERSION_2,
	idempotencyField,
	idempotencyOption,
	monitorLocator,
	optionsCollection,
	returnAllAndLimit,
	show,
	showV1,
	simplifyField,
} from './common';

const R = 'monitor';

export const monitorOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [R] } },
		options: [
			{
				name: 'Bulk Action',
				value: 'bulkAction',
				description: 'Pause, resume or delete up to 100 monitors in one request',
				action: 'Run a bulk action on monitors',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new monitor of any of the WatchFor monitor types',
				action: 'Create a monitor',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a monitor permanently, with its checks, incidents and alert rules',
				action: 'Delete a monitor',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a monitor with its status, config and current incident',
				action: 'Get a monitor',
			},
			{
				name: 'Get Check',
				value: 'getCheck',
				description: 'Retrieve one check of a monitor in detail, including the stored probe result',
				action: 'Get a check of a monitor',
			},
			{
				name: 'Get Checks',
				value: 'getChecks',
				description: 'List the raw check history of a monitor, newest first, with a per-location breakdown',
				action: 'Get checks of a monitor',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of monitors, optionally filtered by status, type, tag or name',
				action: 'Get many monitors',
			},
			{
				name: 'Get Types',
				value: 'getTypes',
				description:
					'List the monitor types with their target format, config fields and alert metrics',
				action: 'Get monitor types',
			},
			{
				name: 'Get Uptime',
				value: 'getUptime',
				description:
					'Get uptime (confirmed critical incidents only), check success and response-time stats for a period',
				action: 'Get uptime of a monitor',
			},
			{
				name: 'Pause',
				value: 'pause',
				description: 'Pause checks of a monitor. Open incidents are closed.',
				action: 'Pause a monitor',
			},
			{
				name: 'Resume',
				value: 'resume',
				description: 'Resume checks of a paused monitor and start one immediate check',
				action: 'Resume a monitor',
			},
			{
				name: 'Run Check Now',
				value: 'checkNow',
				description:
					"Dispatch one immediate check. Spends the plan's hourly Run Check Now budget for this monitor; when it is used up, the node stops with the time the next check is allowed. The result appears in Get Checks within the probe timeout.",
				action: 'Run a check of a monitor now',
			},
			{
				name: 'Set Expected Change',
				value: 'setExpectedChange',
				description:
					'Open a release-marker window so drift on an MCP monitor does not open an incident during a deploy',
				action: 'Set an expected change window on a monitor',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update a monitor. Only the fields you set are changed.',
				action: 'Update a monitor',
			},
		],
		default: 'getAll',
	},
];

const uptimePeriod: INodeProperties = {
	displayName: 'Period',
	name: 'period',
	type: 'options',
	default: '24h',
	options: [
		{ name: 'Last 1 Hour', value: '1h' },
		{ name: 'Last 24 Hours', value: '24h' },
		{ name: 'Last 30 Days', value: '30d' },
		{ name: 'Last 7 Days', value: '7d' },
		{ name: 'Last 90 Days', value: '90d' },
	],
};

const series: INodeProperties = {
	displayName: 'Include Response Time Series',
	name: 'series',
	type: 'boolean',
	default: false,
	description: 'Whether to add bucketed response times on a time axis (periods up to 7 days)',
};

const expectedChangeWindow: INodeProperties = {
	displayName: 'Window (Minutes)',
	name: 'window',
	type: 'number',
	default: 15,
	typeOptions: { minValue: 1, maxValue: 60 },
	description: 'Minutes the release-marker window stays open, 1–60',
};

const expectedChangeNote: INodeProperties = {
	displayName: 'Note',
	name: 'note',
	type: 'string',
	default: '',
	placeholder: 'e.g. v2.4 rollout',
	description: 'Shown in the drift timeline next to the expected change',
};

const includeLocations: INodeProperties = {
	displayName: 'Include Location Breakdown',
	name: 'includeLocations',
	type: 'boolean',
	default: false,
	description:
		'Whether to output one extra item per location with its check count, success rate and response times',
};

const createOrUpdate = ['create', 'update'];

export const monitorFields: INodeProperties[] = [
	// ----------------------------------------------------------------
	// Shared monitor locator
	// ----------------------------------------------------------------
	monitorLocator(R, [
		'delete',
		'get',
		'getCheck',
		'getChecks',
		'getUptime',
		'pause',
		'resume',
		'checkNow',
		'setExpectedChange',
		'update',
	]),

	// ----------------------------------------------------------------
	// Create
	// ----------------------------------------------------------------
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Marketing site',
		description: 'Monitor name, 1–50 characters',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Type Name or ID',
		name: 'type',
		type: 'options',
		required: true,
		default: 'http',
		typeOptions: { loadOptionsMethod: 'getMonitorTypes' },
		description:
			'What to check. The list comes from your WatchFor account, so new monitor types appear here without a node update. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Target',
		name: 'target',
		type: 'string',
		default: '',
		placeholder: 'e.g. https://example.com',
		description:
			'What to monitor. The format depends on the type: a URL for HTTP, host:port for TCP, a domain for DNS or Domain (RDAP). Leave empty for Heartbeat monitors, which get a ping URL instead.',
		displayOptions: showV1(R, ['create']),
	},
	{
		displayName: 'Target',
		name: 'target',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. https://example.com',
		description:
			'What to monitor. The format depends on the type: a URL for HTTP, host:port for TCP, a domain for DNS or Domain (RDAP); Monitor → Get Types lists every format. Heartbeat monitors have no target: they get a ping URL instead. When Type comes from an expression, map Target too; an empty value is fine for Heartbeat rows.',
		displayOptions: {
			show: { resource: [R], operation: ['create'], '@version': FROM_VERSION_2 },
			hide: { type: ['heartbeat'] },
		},
	},
	{
		displayName: 'Location Names or IDs',
		name: 'locations',
		type: 'multiOptions',
		default: [],
		typeOptions: { loadOptionsMethod: 'getLocations' },
		description:
			'Probe locations that run the checks. Most types need at least one (WatchFor says when a type places itself, as Heartbeat does); how many you can use depends on your plan. With an expression you can also pass names such as "Frankfurt" or "London". Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Config Fields',
		name: 'config',
		type: 'resourceMapper',
		noDataExpression: true,
		default: { mappingMode: 'defineBelow', value: null },
		typeOptions: {
			loadOptionsDependsOn: ['type', 'monitorId.value'],
			resourceMapper: {
				resourceMapperMethod: 'getMonitorConfigFields',
				mode: 'add',
				valuesLabel: 'Config Fields',
				addAllFields: false,
				supportAutoMap: false,
				hideNoDataError: true,
				fieldWords: { singular: 'config field', plural: 'config fields' },
			},
		},
		description:
			'Type-specific settings such as the HTTP method, expected status codes or timeouts. The fields are loaded from WatchFor for the selected type; add only the ones you want to set.',
		displayOptions: show(R, createOrUpdate),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(R, ['create']),
		options: [
			{
				displayName: 'Clone From Monitor ID',
				name: 'cloneFromMonitorId',
				type: 'string',
				default: '',
				placeholder: 'e.g. 23f2c5a9-fa90-4fdd-be34-168964174104',
				description:
					'Copy the alert rules and config of an existing monitor of the same type. Locations become optional.',
			},
			{
				displayName: 'Config (JSON)',
				name: 'configJson',
				type: 'json',
				default: '{}',
				description:
					'Type-specific config as JSON. Merged over the config fields above. Useful for lists such as request headers, or when the type comes from an expression.',
			},
			{
				displayName: 'Contact Group Names or IDs',
				name: 'contactGroupIds',
				type: 'multiOptions',
				default: [],
				typeOptions: { loadOptionsMethod: 'getContactGroups' },
				description:
					"Contact groups that receive this monitor's alerts. Defaults to the organization's default group. Choose from the list, or specify IDs using an <a href=\"https://docs.n8n.io/code/expressions/\">expression</a>.",
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				typeOptions: { rows: 2 },
				description: 'Up to 500 characters',
			},
			idempotencyOption(),
			{
				displayName: 'Interval (Seconds)',
				name: 'interval',
				type: 'number',
				default: 300,
				typeOptions: { minValue: 10 },
				description:
					"Seconds between checks. Leave it out to use the type's default; your plan sets the minimum per type (Account → Get Plan shows it).",
			},
			{
				displayName: 'Scheduling Strategy',
				name: 'schedulingStrategy',
				type: 'options',
				default: 'roundrobin',
				options: [
					{
						name: 'Parallel',
						value: 'parallel',
						description: 'Every location checks on every interval (plan feature)',
					},
					{
						name: 'Random',
						value: 'random',
						description: 'A random location checks on each interval',
					},
					{
						name: 'Round Robin',
						value: 'roundrobin',
						description: 'Locations take turns, one check per interval',
					},
				],
			},
			{
				displayName: 'Start Paused',
				name: 'isPaused',
				type: 'boolean',
				default: false,
				description: 'Whether to create the monitor without starting checks',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				placeholder: 'e.g. prod, api',
				description:
					'Comma-separated, up to 10. Lowercase letters, digits, "-" and ":" only.',
			},
		],
	},

	// ----------------------------------------------------------------
	// Update
	// ----------------------------------------------------------------
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(R, ['update']),
		options: [
			{
				displayName: 'Config (JSON)',
				name: 'configJson',
				type: 'json',
				default: '{}',
				description:
					'Partial config as JSON, merged over the config fields above. Keys you leave out are kept; a key set to null is removed; lists replace the stored list.',
			},
			{
				displayName: 'Contact Group Names or IDs',
				name: 'contactGroupIds',
				type: 'multiOptions',
				default: [],
				typeOptions: { loadOptionsMethod: 'getContactGroups' },
				description:
					"Contact groups that receive this monitor's alerts. Choose from the list, or specify IDs using an <a href=\"https://docs.n8n.io/code/expressions/\">expression</a>.",
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				typeOptions: { rows: 2 },
				description: 'Up to 500 characters',
			},
			{
				displayName: 'Interval (Seconds)',
				name: 'interval',
				type: 'number',
				default: 300,
				typeOptions: { minValue: 10 },
				description: 'Seconds between checks',
			},
			{
				displayName: 'Location Names or IDs',
				name: 'locations',
				type: 'multiOptions',
				default: [],
				typeOptions: { loadOptionsMethod: 'getLocations' },
				description:
					'Replaces the probe locations. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
			},
			{
				displayName: 'Scheduling Strategy',
				name: 'schedulingStrategy',
				type: 'options',
				default: 'roundrobin',
				options: [
					{ name: 'Parallel', value: 'parallel' },
					{ name: 'Random', value: 'random' },
					{ name: 'Round Robin', value: 'roundrobin' },
				],
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				placeholder: 'e.g. prod, api',
				description: 'Comma-separated. Replaces the current tags.',
			},
			{
				displayName: 'Target',
				name: 'target',
				type: 'string',
				default: '',
			},
		],
	},

	// ----------------------------------------------------------------
	// Get / Get Many
	// ----------------------------------------------------------------
	...returnAllAndLimit(R, ['getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(R, ['getAll']),
		options: [
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				placeholder: 'e.g. api',
				description: 'Case-insensitive match on the monitor name and target',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'down',
				options: [
					{ name: 'Degraded', value: 'degraded', description: 'Failing check or unconfirmed rule, or open warning incident' },
					{ name: 'Down', value: 'down', description: 'Confirmed critical incident open' },
					{ name: 'Paused', value: 'paused' },
					{ name: 'Unknown', value: 'unknown', description: 'No data yet' },
					{ name: 'Up', value: 'up' },
				],
			},
			{
				displayName: 'Tag',
				name: 'tag',
				type: 'string',
				default: '',
				placeholder: 'e.g. prod',
			},
			{
				displayName: 'Type Name or ID',
				name: 'type',
				type: 'options',
				default: '',
				typeOptions: { loadOptionsMethod: 'getMonitorTypes' },
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
		],
	},
	simplifyField(R, ['get', 'getAll']),

	// ----------------------------------------------------------------
	// Bulk action
	// ----------------------------------------------------------------
	{
		displayName: 'Action',
		name: 'bulkAction',
		type: 'options',
		default: 'pause',
		options: [
			{ name: 'Delete', value: 'delete', description: 'Delete the monitors permanently' },
			{ name: 'Pause', value: 'pause' },
			{ name: 'Resume', value: 'resume' },
		],
		displayOptions: show(R, ['bulkAction']),
	},
	{
		displayName: 'Monitor IDs',
		name: 'monitorIds',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 23f2c5a9-…, 232f56c8-…',
		description:
			'Up to 100 monitor IDs, comma-separated or as an array from an expression. IDs from another organization are listed in "skipped".',
		displayOptions: show(R, ['bulkAction']),
	},

	// ----------------------------------------------------------------
	// Checks
	// ----------------------------------------------------------------
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		required: true,
		default: '',
		description: 'The run_id of the check, as listed by Get Checks',
		displayOptions: show(R, ['getCheck']),
	},
	...returnAllAndLimit(R, ['getChecks']),
	{
		displayName: 'Filters',
		name: 'checkFilters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(R, ['getChecks']),
		options: [
			{
				displayName: 'Hours',
				name: 'hours',
				type: 'number',
				default: 24,
				typeOptions: { minValue: 1 },
				description:
					"Window in hours. Cut to your plan's check history when it reaches further back.",
			},
			{
				displayName: 'Result',
				name: 'success',
				type: 'options',
				default: 'failed',
				options: [
					{ name: 'Failed Checks Only', value: 'failed' },
					{ name: 'Passing Checks Only', value: 'passed' },
				],
			},
		],
	},
	simplifyField(R, ['getChecks']),
	{ ...includeLocations, displayOptions: showV1(R, ['getChecks']) },
	optionsCollection(R, ['getChecks'], [includeLocations]),

	// ----------------------------------------------------------------
	// Uptime
	// ----------------------------------------------------------------
	{ ...uptimePeriod, default: '30d', displayOptions: showV1(R, ['getUptime']) },
	{ ...series, displayOptions: showV1(R, ['getUptime']) },
	optionsCollection(R, ['getUptime'], [
		series,
		{
			...uptimePeriod,
			description: 'The period the figures cover. Without this option WatchFor uses the last 24 hours.',
		},
	]),

	// ----------------------------------------------------------------
	// Types
	// ----------------------------------------------------------------
	{
		displayName: 'Type Name or ID',
		name: 'typeFilter',
		type: 'options',
		default: '',
		typeOptions: { loadOptionsMethod: 'getMonitorTypesWithAll' },
		description:
			'Return one type only, or all types. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: showV1(R, ['getTypes']),
	},
	optionsCollection(
		R,
		['getTypes'],
		[
			{
				displayName: 'Type Name or ID',
				name: 'type',
				type: 'options',
				default: '',
				typeOptions: { loadOptionsMethod: 'getMonitorTypes' },
				description:
					'Return this type only. Without this filter every type is returned. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
		],
		{ name: 'typeFilters', displayName: 'Filters', placeholder: 'Add Filter' },
	),

	// ----------------------------------------------------------------
	// Check now / pause / resume / expected change
	// ----------------------------------------------------------------
	{ ...expectedChangeWindow, displayOptions: showV1(R, ['setExpectedChange']) },
	{ ...expectedChangeNote, displayOptions: showV1(R, ['setExpectedChange']) },
	idempotencyField(R, ['checkNow', 'pause', 'resume', 'setExpectedChange', 'bulkAction']),

	// Version 2: optional parameters in an Options collection
	optionsCollection(R, ['bulkAction', 'checkNow', 'pause', 'resume'], [idempotencyOption()]),
	optionsCollection(R, ['setExpectedChange'], [
		idempotencyOption(),
		expectedChangeNote,
		{
			...expectedChangeWindow,
			description: 'Minutes the release-marker window stays open, 1–60. Without this option the window is 15 minutes.',
		},
	]),
];
