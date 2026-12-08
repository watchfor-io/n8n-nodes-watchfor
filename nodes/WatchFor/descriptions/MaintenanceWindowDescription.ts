import type { INodeProperties } from 'n8n-workflow';
import {
	idempotencyField,
	idempotencyOption,
	optionsCollection,
	returnAllAndLimit,
	show,
	simpleLocator,
	simplifyField,
} from './common';

const R = 'maintenanceWindow';

export const maintenanceWindowOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [R] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description:
					'Schedule a maintenance window: alerts for the selected monitors are silenced and the time is left out of uptime, while checks keep running',
				action: 'Create a maintenance window',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a maintenance window permanently. Active silences are lifted.',
				action: 'Delete a maintenance window',
			},
			{
				name: 'End Now',
				value: 'complete',
				description:
					'End a running maintenance window now, e.g. when the deploy it covered has finished: alerts resume at once and the uptime exclusion stops now instead of at the planned end. The window stays on record; for a recurring window only the current run ends. Returns the window with ended_at and planned_end_at. A window that is not running (planned, switched off or already over) is refused and nothing changes.',
				action: 'End a maintenance window now',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a maintenance window',
				action: 'Get a maintenance window',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of maintenance windows, latest start first',
				action: 'Get many maintenance windows',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update a maintenance window, or disable it. To end a running window early, use End Now.',
				action: 'Update a maintenance window',
			},
		],
		default: 'create',
	},
];

const monitorTargetOptions: INodeProperties[] = [
	{
		displayName: 'Monitor Names or IDs',
		name: 'monitorIds',
		type: 'multiOptions',
		default: [],
		typeOptions: { loadOptionsMethod: 'getMonitors' },
		description:
			'Monitors covered by the window. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Monitor Tags',
		name: 'monitorTags',
		type: 'string',
		default: '',
		placeholder: 'e.g. prod, api',
		description: 'Comma-separated. Every monitor with one of these tags is covered, including monitors added later.',
	},
];

export const maintenanceWindowFields: INodeProperties[] = [
	simpleLocator(
		R,
		['complete', 'delete', 'get', 'update'],
		'maintenanceWindowId',
		'Maintenance Window',
		'searchMaintenanceWindows',
		'The maintenance window to use',
	),

	// Create
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Database upgrade',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Starts At',
		name: 'startsAt',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'When the window starts. Use {{ $now }} to start it right away.',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Duration (Minutes)',
		name: 'durationMinutes',
		type: 'number',
		required: true,
		default: 60,
		typeOptions: { minValue: 1 },
		displayOptions: show(R, ['create']),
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
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				typeOptions: { rows: 2 },
			},
			{
				displayName: 'Exclude From SLA',
				name: 'excludeFromSla',
				type: 'boolean',
				default: true,
				description: 'Whether the window is left out of uptime and SLA figures',
			},
			idempotencyOption(),
			{
				displayName: 'Mark Incidents as Maintenance',
				name: 'markMaintenance',
				type: 'boolean',
				default: true,
				description: 'Whether incidents that open during the window are marked as maintenance',
			},
			...monitorTargetOptions,
			{
				displayName: 'Recurrence',
				name: 'recurrence',
				type: 'options',
				default: 'once',
				options: [
					{ name: 'Daily', value: 'daily' },
					{ name: 'Monthly', value: 'monthly' },
					{ name: 'Once', value: 'once' },
					{ name: 'Weekly', value: 'weekly' },
				],
			},
			{
				displayName: 'Recurrence Until',
				name: 'recurrenceUntil',
				type: 'dateTime',
				default: '',
				description: 'Last day a recurring window runs',
			},
			{
				displayName: 'Suppress Alerts',
				name: 'suppressAlerts',
				type: 'boolean',
				default: true,
				description: 'Whether notifications for the covered monitors are silenced during the window',
			},
			{
				displayName: 'Timezone',
				name: 'timezone',
				type: 'string',
				default: '',
				placeholder: 'e.g. Europe/Vilnius',
				description: 'IANA timezone the recurrence follows. Defaults to UTC.',
			},
		],
	},

	// Update
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(R, ['update']),
		options: [
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				typeOptions: { rows: 2 },
			},
			{
				displayName: 'Duration (Minutes)',
				name: 'durationMinutes',
				type: 'number',
				default: 60,
				typeOptions: { minValue: 1 },
			},
			{
				displayName: 'Enabled',
				name: 'enabled',
				type: 'boolean',
				default: true,
				description:
					'Whether the window is active. Set to false to disable it without deleting it. To end a running window now, use End Now: it also stops the uptime exclusion at once.',
			},
			{
				displayName: 'Exclude From SLA',
				name: 'excludeFromSla',
				type: 'boolean',
				default: true,
				description: 'Whether the window is left out of uptime and SLA figures',
			},
			...monitorTargetOptions,
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
			},
			{
				displayName: 'Starts At',
				name: 'startsAt',
				type: 'dateTime',
				default: '',
			},
			{
				displayName: 'Suppress Alerts',
				name: 'suppressAlerts',
				type: 'boolean',
				default: true,
				description: 'Whether notifications for the covered monitors are silenced during the window',
			},
		],
	},

	// Get Many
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
				displayName: 'State',
				name: 'state',
				type: 'options',
				default: 'active',
				options: [
					{ name: 'Active', value: 'active', description: 'Running right now' },
					{ name: 'Upcoming', value: 'upcoming' },
				],
			},
		],
	},
	simplifyField(R, ['get', 'getAll']),
	idempotencyField(R, ['complete']),
	optionsCollection(R, ['complete'], [idempotencyOption()]),
];
