import type { INodeProperties } from 'n8n-workflow';
import { optionsCollection, returnAllAndLimit, show, showV1, showV2 } from './common';

function operations(
	resource: string,
	defaultOperation: string,
	options: Array<{ name: string; value: string; description: string; action: string }>,
): INodeProperties {
	return {
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource] } },
		options,
		default: defaultOperation,
	};
}

// ====================================================================
// Account
// ====================================================================

export const accountOperations: INodeProperties[] = [
	operations('account', 'getSummary', [
		{
			name: 'Get',
			value: 'get',
			description: 'Identify the API key: its organization and scope (read or write)',
			action: 'Get the account',
		},
		{
			name: 'Get Plan',
			value: 'getPlan',
			description: 'Get the current plan, its limits and live usage (monitors, hosts, status pages, API requests per minute)',
			action: 'Get the plan and usage',
		},
		{
			name: 'Get Summary',
			value: 'getSummary',
			description:
				'Get a one-call snapshot: monitor status counts, open incidents, maintenance, hosts and expiring certificates and domains',
			action: 'Get the organization summary',
		},
	]),
];

export const accountFields: INodeProperties[] = [];

// ====================================================================
// Activity
// ====================================================================

const ACT = 'activity';

export const activityOperations: INodeProperties[] = [
	operations(ACT, 'getAll', [
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'Retrieve the audit trail of the organization: who changed what, and when',
			action: 'Get many activity entries',
		},
	]),
];

export const activityFields: INodeProperties[] = [
	...returnAllAndLimit(ACT, ['getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(ACT, ['getAll']),
		options: [
			{
				displayName: 'Entity ID',
				name: 'entity_id',
				type: 'string',
				default: '',
				description: 'Only entries about this object, e.g. a monitor ID',
			},
			{
				displayName: 'Entity Type',
				name: 'entity_type',
				type: 'string',
				default: '',
				placeholder: 'e.g. monitor',
			},
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Free-text search over action, actor and change details',
			},
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
			},
			{
				displayName: 'Until',
				name: 'until',
				type: 'dateTime',
				default: '',
			},
		],
	},
];

// ====================================================================
// Location
// ====================================================================

export const locationOperations: INodeProperties[] = [
	operations('location', 'getAll', [
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List the probe locations with region, country and capabilities (IPv6, browser checks and more)',
			action: 'Get many locations',
		},
	]),
];

export const locationFields: INodeProperties[] = [];

// ====================================================================
// Notification (delivery log)
// ====================================================================

const NOTIF = 'notification';

export const notificationOperations: INodeProperties[] = [
	operations(NOTIF, 'getAll', [
		{
			name: 'Get Many',
			value: 'getAll',
			description:
				'Retrieve the alert delivery history: each notification attempt per channel, with status and error',
			action: 'Get many notifications',
		},
	]),
];

export const notificationFields: INodeProperties[] = [
	...returnAllAndLimit(NOTIF, ['getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(NOTIF, ['getAll']),
		options: [
			{
				displayName: 'Channel Type',
				name: 'channel_type',
				type: 'string',
				default: '',
				placeholder: 'e.g. slack',
			},
			{
				displayName: 'Incident ID',
				name: 'incident_id',
				type: 'number',
				default: 0,
			},
			{
				displayName: 'Monitor ID',
				name: 'monitor_id',
				type: 'string',
				default: '',
			},
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'failed',
				options: [
					{ name: 'Failed', value: 'failed' },
					{ name: 'Sent', value: 'sent' },
					{ name: 'Silenced', value: 'silenced' },
				],
			},
			{
				displayName: 'Until',
				name: 'until',
				type: 'dateTime',
				default: '',
			},
		],
	},
];

// ====================================================================
// On-call schedule
// ====================================================================

export const onCallScheduleOperations: INodeProperties[] = [
	operations('onCallSchedule', 'getAll', [
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List the on-call schedules with the person on call right now and upcoming shifts',
			action: 'Get many on call schedules',
		},
	]),
];

export const onCallScheduleFields: INodeProperties[] = [];

// ====================================================================
// Report
// ====================================================================

const REP = 'report';

export const reportOperations: INodeProperties[] = [
	operations(REP, 'get', [
		{
			name: 'Get',
			value: 'get',
			description:
				'Get the organization report for a period compared with the previous one: uptime, incidents, MTTR, response times, per-monitor rows and insights',
			action: 'Get a report',
		},
		{
			name: 'Get Schedules',
			value: 'getSchedules',
			description: 'Get the weekly and monthly report email settings with their recipients',
			action: 'Get report schedules',
		},
		{
			name: 'Update Schedule',
			value: 'updateSchedule',
			description: 'Enable or disable the weekly or monthly report email, or set its recipients (up to 5)',
			action: 'Update a report schedule',
		},
	]),
];

export const reportFields: INodeProperties[] = [
	{
		displayName: 'Period',
		name: 'period',
		type: 'options',
		default: '7d',
		options: [
			{ name: 'Last 30 Days', value: '30d' },
			{ name: 'Last 7 Days', value: '7d' },
			{ name: 'Custom', value: 'custom', description: 'Needs the advanced reports plan feature, up to 92 days' },
		],
		displayOptions: show(REP, ['get']),
	},
	{
		displayName: 'From',
		name: 'from',
		type: 'dateTime',
		required: true,
		default: '',
		displayOptions: { show: { resource: [REP], operation: ['get'], period: ['custom'] } },
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'dateTime',
		required: true,
		default: '',
		displayOptions: { show: { resource: [REP], operation: ['get'], period: ['custom'] } },
	},
	{
		displayName: 'Options',
		name: 'reportOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(REP, ['get']),
		options: [
			{
				displayName: 'Include Insights',
				name: 'insights',
				type: 'boolean',
				default: true,
				description: 'Whether to include the plain-language insights',
			},
			{
				displayName: 'Include Monitors Table',
				name: 'monitors_table',
				type: 'boolean',
				default: true,
				description: 'Whether to include one row per monitor',
			},
			{
				displayName: 'Include Response Time',
				name: 'response_time',
				type: 'boolean',
				default: true,
				description: 'Whether to include the response-time block',
			},
			{
				displayName: 'Monitor IDs',
				name: 'monitor_ids',
				type: 'string',
				default: '',
				description: 'Comma-separated. Scope the report to these monitors (advanced reports).',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				description: 'Comma-separated. Scope the report to monitors with these tags (advanced reports).',
			},
		],
	},
	{
		displayName: 'Frequency',
		name: 'frequency',
		type: 'options',
		default: 'weekly',
		options: [
			{ name: 'Monthly', value: 'monthly' },
			{ name: 'Weekly', value: 'weekly' },
		],
		displayOptions: show(REP, ['updateSchedule']),
	},
	{
		displayName: 'Update Fields',
		name: 'scheduleFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(REP, ['updateSchedule']),
		options: [
			{
				displayName: 'Enabled',
				name: 'enabled',
				type: 'boolean',
				default: true,
				description: 'Whether the report email is sent. Enabling needs at least one recipient.',
			},
			{
				displayName: 'Recipients',
				name: 'recipients',
				type: 'string',
				default: '',
				placeholder: 'e.g. nathan@example.com, ops@example.com',
				description: 'Comma-separated email addresses, up to 5. Replaces the current list; an empty list disables the email.',
			},
		],
	},
];

// ====================================================================
// Third-party service
// ====================================================================

const TPS = 'thirdPartyService';

export const thirdPartyServiceOperations: INodeProperties[] = [
	operations(TPS, 'getAll', [
		{
			name: 'Get',
			value: 'get',
			description: 'Retrieve a third-party service with the component names its status page lists',
			action: 'Get a third party service',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description:
				'List the third-party services (GitHub, Cloudflare, Stripe and more) a status page component can mirror',
			action: 'Get many third party services',
		},
	]),
];

const serviceSearch: INodeProperties = {
	displayName: 'Search',
	name: 'q',
	type: 'string',
	default: '',
	placeholder: 'e.g. cloud',
	description: 'Match on name, slug or category',
};

export const thirdPartyServiceFields: INodeProperties[] = [
	{
		displayName: 'Service',
		name: 'serviceSlug',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchThirdPartyServices', searchable: true },
			},
			{
				displayName: 'Slug',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. github',
			},
		],
		displayOptions: show(TPS, ['get']),
	},
	...returnAllAndLimit(TPS, ['getAll']),
	{ ...serviceSearch, displayOptions: showV1(TPS, ['getAll']) },
	optionsCollection(TPS, ['getAll'], [serviceSearch], {
		name: 'filters',
		displayName: 'Filters',
		placeholder: 'Add Filter',
	}),
];

// ====================================================================
// Variable
// ====================================================================

const VAR = 'variable';

export const variableOperations: INodeProperties[] = [
	operations(VAR, 'getAll', [
		{
			name: 'Delete',
			value: 'delete',
			description: 'Delete a variable. Checks that read it get no value from their next run.',
			action: 'Delete a variable',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description:
				'List the organization variables and secrets that checks read (secret values are never returned)',
			action: 'Get many variables',
		},
		{
			name: 'Set',
			value: 'set',
			description:
				'Create or replace a variable or secret, e.g. to rotate a password used by a browser check. Checks that read it are re-synced.',
			action: 'Set a variable',
		},
	]),
];

export const variableFields: INodeProperties[] = [
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. LOGIN_PASSWORD',
		description:
			'Shell-style name. Browser checks read it as process.env.NAME; HTTP, API and MCP checks as {{NAME}}.',
		displayOptions: show(VAR, ['set', 'delete']),
	},
	{
		displayName: 'Value',
		name: 'value',
		type: 'string',
		typeOptions: { password: true },
		default: '',
		displayOptions: showV1(VAR, ['set']),
	},
	{
		displayName: 'Value',
		name: 'value',
		type: 'string',
		typeOptions: { password: true },
		required: true,
		default: '',
		description: 'The value checks read. It replaces the stored value.',
		displayOptions: showV2(VAR, ['set']),
	},
	{
		displayName: 'Secret',
		name: 'secret',
		type: 'boolean',
		default: true,
		description: 'Whether the value is write-only: it is never shown or returned again',
		displayOptions: showV1(VAR, ['set']),
	},
	{
		// Required, not an option: left out, WatchFor would keep an existing variable's kind and store
		// a new one as plain text. The node always sends an explicit secret: true or false.
		displayName: 'Store As',
		name: 'storeAs',
		type: 'options',
		required: true,
		default: 'secret',
		options: [
			{
				name: 'Plain',
				value: 'plain',
				description: 'Checks read it, and the dashboard and the API show the value',
			},
			{
				name: 'Secret (Write-Only)',
				value: 'secret',
				description: 'Checks read it; the value is never shown or returned again',
			},
		],
		description: 'How WatchFor keeps the value. A secret can be replaced or deleted later, but not read.',
		displayOptions: showV2(VAR, ['set']),
	},
];
