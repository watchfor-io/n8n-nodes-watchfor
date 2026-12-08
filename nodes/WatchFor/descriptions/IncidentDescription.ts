import type { INodeProperties } from 'n8n-workflow';
import {
	idempotencyField,
	idempotencyOption,
	incidentLocator,
	optionsCollection,
	returnAllAndLimit,
	show,
	showV1,
	simplifyField,
} from './common';

const R = 'incident';

export const incidentOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [R] } },
		options: [
			{
				name: 'Acknowledge',
				value: 'acknowledge',
				description: 'Acknowledge an open incident so escalation stops. Resolved incidents cannot be acknowledged.',
				action: 'Acknowledge an incident',
			},
			{
				name: 'Exclude From Uptime',
				value: 'exclude',
				description:
					'Mark a resolved incident as a false positive: kept on record, left out of uptime, SLA, reports and the status page',
				action: 'Exclude an incident from uptime',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve an incident with its root cause, trigger and timeline',
				action: 'Get an incident',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of incidents, newest first, filtered by status, severity, monitor or time',
				action: 'Get many incidents',
			},
			{
				name: 'Get Post-Mortem',
				value: 'getPostmortem',
				description: 'Retrieve the post-mortem of an incident',
				action: 'Get the post mortem of an incident',
			},
			{
				name: 'Get Stats',
				value: 'getStats',
				description:
					'Get incident totals by severity, MTTR, MTBF and the most unstable monitors for a period',
				action: 'Get incident stats',
			},
			{
				name: 'Include in Uptime',
				value: 'include',
				description: 'Undo a false-positive mark so the incident counts as downtime again',
				action: 'Include an incident in uptime',
			},
			{
				name: 'Mark as Maintenance',
				value: 'markMaintenance',
				description:
					'Retroactively treat a resolved incident as planned maintenance, excluded from uptime and SLA',
				action: 'Mark an incident as maintenance',
			},
			{
				name: 'Resolve',
				value: 'resolve',
				description: 'Resolve an incident. Resolution finishes in the background; the output shows the current state.',
				action: 'Resolve an incident',
			},
			{
				name: 'Update Post-Mortem',
				value: 'updatePostmortem',
				description: 'Create or update the post-mortem draft of an incident',
				action: 'Update the post mortem of an incident',
			},
		],
		default: 'getAll',
	},
];

const reason: INodeProperties = {
	displayName: 'Reason',
	name: 'reason',
	type: 'string',
	default: '',
	placeholder: 'e.g. Probe-side DNS outage, the site was up',
	description: 'Why this incident is a false positive. Kept on the record.',
};

const statsPeriod: INodeProperties = {
	displayName: 'Period',
	name: 'period',
	type: 'options',
	default: '7d',
	options: [
		{ name: 'Last 24 Hours', value: '24h' },
		{ name: 'Last 30 Days', value: '30d' },
		{ name: 'Last 7 Days', value: '7d' },
		{ name: 'Last 90 Days', value: '90d' },
	],
};

export const incidentFields: INodeProperties[] = [
	incidentLocator(R, [
		'acknowledge',
		'exclude',
		'get',
		'getPostmortem',
		'include',
		'markMaintenance',
		'resolve',
		'updatePostmortem',
	]),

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
				displayName: 'Monitor ID',
				name: 'monitorId',
				type: 'string',
				default: '',
				placeholder: 'e.g. 23f2c5a9-fa90-4fdd-be34-168964174104',
				description: 'Only incidents of this monitor',
			},
			{
				displayName: 'Severity',
				name: 'severity',
				type: 'options',
				default: 'critical',
				options: [
					{ name: 'Critical', value: 'critical' },
					{ name: 'Warning', value: 'warning' },
				],
			},
			{
				displayName: 'Started After',
				name: 'since',
				type: 'dateTime',
				default: '',
				description: 'Only incidents that started at or after this time',
			},
			{
				displayName: 'Started Before',
				name: 'until',
				type: 'dateTime',
				default: '',
				description: 'Only incidents that started before this time',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'firing',
				options: [
					{ name: 'Acknowledged', value: 'acknowledged' },
					{ name: 'Firing', value: 'firing', description: 'Open and not acknowledged' },
					{ name: 'Resolved', value: 'resolved' },
				],
			},
		],
	},
	simplifyField(R, ['get', 'getAll']),

	// Exclude (version 1: top level; version 2: in Options)
	{ ...reason, displayOptions: showV1(R, ['exclude']) },

	// Stats (version 1: top level, 30 days by default; version 2: in Options)
	{ ...statsPeriod, default: '30d', displayOptions: showV1(R, ['getStats']) },

	// Version 2: optional parameters in an Options collection
	optionsCollection(R, ['acknowledge', 'include', 'markMaintenance', 'resolve'], [idempotencyOption()]),
	optionsCollection(R, ['exclude'], [idempotencyOption(), reason]),
	optionsCollection(R, ['getStats'], [
		{
			...statsPeriod,
			description: 'The period the stats cover. Without this option WatchFor uses the last 7 days.',
		},
	]),

	// Update post-mortem
	{
		displayName: 'Update Fields',
		name: 'postmortemFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(R, ['updatePostmortem']),
		options: [
			{
				displayName: 'Action Items',
				name: 'addActionItems',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				placeholder: 'Add Action Item',
				description: 'Action items to append',
				options: [
					{
						displayName: 'Action Item',
						name: 'item',
						values: [
							{
								displayName: 'Title',
								name: 'title',
								type: 'string',
								default: '',
							},
							{
								displayName: 'Due Date',
								name: 'due_date',
								type: 'dateTime',
								default: '',
							},
						],
					},
				],
			},
			{
				displayName: 'Detection',
				name: 'detection',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
			{
				displayName: 'Impact',
				name: 'impact',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
			{
				displayName: 'Resolution',
				name: 'resolution',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
			{
				displayName: 'Root Cause',
				name: 'root_cause',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
			{
				displayName: 'Root Cause Category',
				name: 'root_cause_category',
				type: 'options',
				default: 'unknown',
				options: [
					{ name: 'Capacity', value: 'capacity' },
					{ name: 'Config Change', value: 'config_change' },
					{ name: 'Dependency', value: 'dependency' },
					{ name: 'Deploy', value: 'deploy' },
					{ name: 'Hardware', value: 'hardware' },
					{ name: 'Human Error', value: 'human_error' },
					{ name: 'Network', value: 'network' },
					{ name: 'Other', value: 'other' },
					{ name: 'Security', value: 'security' },
					{ name: 'Unknown', value: 'unknown' },
				],
			},
			{
				displayName: 'Severity',
				name: 'severity',
				type: 'options',
				default: 'major',
				options: [
					{ name: 'Critical', value: 'critical' },
					{ name: 'Major', value: 'major' },
					{ name: 'Minor', value: 'minor' },
				],
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'draft',
				options: [
					{ name: 'Completed', value: 'completed' },
					{ name: 'Draft', value: 'draft' },
				],
			},
			{
				displayName: 'Summary',
				name: 'summary',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
			{
				displayName: 'Timeline Entries',
				name: 'addTimeline',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				placeholder: 'Add Timeline Entry',
				description: 'Timeline entries to append',
				options: [
					{
						displayName: 'Entry',
						name: 'entry',
						values: [
							{
								displayName: 'At',
								name: 'at',
								type: 'dateTime',
								default: '',
							},
							{
								displayName: 'Text',
								name: 'text',
								type: 'string',
								default: '',
							},
						],
					},
				],
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
			},
			{
				displayName: 'What Could Have Gone Better',
				name: 'what_could_have_gone_better',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
			{
				displayName: 'What Went Well',
				name: 'what_went_well',
				type: 'string',
				default: '',
				typeOptions: { rows: 3 },
			},
		],
	},
	idempotencyField(R, ['acknowledge', 'resolve', 'exclude', 'include', 'markMaintenance']),
];
