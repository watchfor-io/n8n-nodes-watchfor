import type { INodeProperties } from 'n8n-workflow';
import { idempotencyOption, monitorLocator, show, simpleLocator } from './common';

const R = 'alertRule';

export const alertRuleOperations: INodeProperties[] = [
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
					'Create an alert rule on a monitor, e.g. open a critical incident when the HTTP status code is not 2xx',
				action: 'Create an alert rule',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete an alert rule permanently. System rules cannot be deleted.',
				action: 'Delete an alert rule',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve an alert rule',
				action: 'Get an alert rule',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve the alert rules of a monitor',
				action: 'Get many alert rules',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update an alert rule, or enable or disable it',
				action: 'Update an alert rule',
			},
		],
		default: 'getAll',
	},
];

const ruleOptions: INodeProperties[] = [
	{
		displayName: 'Contact Group Name or ID',
		name: 'contactGroupId',
		type: 'options',
		default: '',
		typeOptions: { loadOptionsMethod: 'getContactGroups' },
		description:
			"Who is notified. Leave empty to use the monitor's contact groups. Choose from the list, or specify an ID using an <a href=\"https://docs.n8n.io/code/expressions/\">expression</a>.",
	},
	{
		displayName: 'Duration Window (Seconds)',
		name: 'durationWindow',
		type: 'number',
		default: 0,
		typeOptions: { minValue: 0 },
		description: 'The condition must hold for this long before the rule fires',
	},
	{
		displayName: 'Failure Threshold',
		name: 'failureThreshold',
		type: 'number',
		default: 1,
		typeOptions: { minValue: 1 },
		description: 'Consecutive failing checks before the rule fires',
	},
	{
		displayName: 'Min Failed Locations',
		name: 'minFailedProbes',
		type: 'number',
		default: 1,
		typeOptions: { minValue: 1 },
		description: 'How many locations must see the failure before the rule fires',
	},
	{
		displayName: 'Regions',
		name: 'regions',
		type: 'multiOptions',
		default: [],
		options: [
			{ name: 'Africa', value: 'africa' },
			{ name: 'Asia', value: 'asia' },
			{ name: 'Europe', value: 'europe' },
			{ name: 'Middle East', value: 'middle-east' },
			{ name: 'North America', value: 'north-america' },
			{ name: 'Oceania', value: 'oceania' },
			{ name: 'South America', value: 'south-america' },
		],
		description: 'Only evaluate checks from these regions. Leave empty for all.',
	},
	{
		displayName: 'Severity',
		name: 'severity',
		type: 'options',
		default: 'critical',
		options: [
			{ name: 'Critical', value: 'critical', description: 'Counts as downtime' },
			{ name: 'Warning', value: 'warning', description: 'Degraded, not downtime' },
		],
	},
];

export const alertRuleFields: INodeProperties[] = [
	monitorLocator(R, ['create', 'delete', 'get', 'getAll', 'update']),
	simpleLocator(
		R,
		['delete', 'get', 'update'],
		'alertRuleId',
		'Alert Rule',
		'searchAlertRules',
		'The alert rule of the monitor',
	),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Status code not 2xx',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Metric Name or ID',
		name: 'metric',
		type: 'options',
		required: true,
		default: '',
		typeOptions: { loadOptionsMethod: 'getAlertMetrics', loadOptionsDependsOn: ['monitorId.value'] },
		description:
			'What the rule evaluates. Metrics are loaded for the selected monitor\'s type, with the exact strings the alerting engine expects; Monitor → Get Types lists them with example values. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Operator Name or ID',
		name: 'operator',
		type: 'options',
		required: true,
		default: '',
		typeOptions: { loadOptionsMethod: 'getAlertOperators', loadOptionsDependsOn: ['monitorId.value'] },
		description:
			'How the metric is compared with the value. Operators are loaded for the selected monitor\'s type. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Value',
		name: 'value',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. false',
		description:
			'Threshold to compare with, as text. Examples: false for Up / Down, 2000 for response time in ms, ["2xx","3xx"] for status code groups.',
		displayOptions: show(R, ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(R, ['create']),
		options: [...ruleOptions, idempotencyOption()],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(R, ['update']),
		options: [
			...ruleOptions,
			{
				displayName: 'Enabled',
				name: 'enabled',
				type: 'boolean',
				default: true,
				description: 'Whether the rule is evaluated',
			},
			{
				displayName: 'Metric',
				name: 'metric',
				type: 'string',
				default: '',
				placeholder: 'e.g. response_time_ms',
				description:
					"The exact metric string the alerting engine expects for the monitor's type. Monitor → Get Types lists them with example values.",
			},
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{
				displayName: 'Operator',
				name: 'operator',
				type: 'string',
				default: '',
				placeholder: 'e.g. >',
				description: "An operator of the monitor's type, as listed by Monitor → Get Types",
			},
			{ displayName: 'Value', name: 'value', type: 'string', default: '' },
		],
	},
];
