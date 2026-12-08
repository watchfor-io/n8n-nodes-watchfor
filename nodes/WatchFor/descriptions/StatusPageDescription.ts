import type { INodeProperties } from 'n8n-workflow';
import {
	idempotencyOption,
	optionsCollection,
	returnAllAndLimit,
	show,
	showV1,
	simpleLocator,
	simplifyField,
	statusPageLocator,
} from './common';

// ====================================================================
// Status Page
// ====================================================================

const SP = 'statusPage';

export const statusPageOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [SP] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new status page',
				action: 'Create a status page',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a status page permanently',
				action: 'Delete a status page',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a status page with its components and overall status',
				action: 'Get a status page',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of status pages',
				action: 'Get many status pages',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update a status page',
				action: 'Update a status page',
			},
		],
		default: 'getAll',
	},
];

const pageSettings: INodeProperties[] = [
	{
		displayName: 'Auto-Publish Incidents',
		name: 'autoPublishIncidents',
		type: 'boolean',
		default: false,
		description: 'Whether incidents of the monitors on the page are published automatically',
	},
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		default: '',
		typeOptions: { rows: 2 },
	},
	{
		displayName: 'Dim Untracked Days',
		name: 'dimUntrackedDays',
		type: 'boolean',
		default: false,
		description: 'Whether days before a monitor existed are shown dimmed in the history bars',
	},
	{
		displayName: 'Logo Position',
		name: 'logoPosition',
		type: 'options',
		default: 'left',
		options: [
			{ name: 'Center', value: 'center' },
			{ name: 'Left', value: 'left' },
			{ name: 'Right', value: 'right' },
		],
	},
	{
		displayName: 'Password',
		name: 'password',
		type: 'string',
		typeOptions: { password: true },
		default: '',
		description: 'Protect the page with a password',
	},
	{
		displayName: 'Public',
		name: 'isPublic',
		type: 'boolean',
		default: true,
		description: 'Whether the page is reachable without signing in',
	},
	{
		displayName: 'Theme',
		name: 'theme',
		type: 'options',
		default: 'auto',
		options: [
			{ name: 'Auto', value: 'auto', description: "Follows the visitor's system setting" },
			{ name: 'Dark', value: 'dark' },
			{ name: 'Light', value: 'light' },
		],
	},
];

export const statusPageFields: INodeProperties[] = [
	statusPageLocator(SP, ['delete', 'get', 'update']),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Acme Status',
		displayOptions: show(SP, ['create']),
	},
	{
		displayName: 'Slug',
		name: 'slug',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. acme',
		description: 'Used in the page URL',
		displayOptions: show(SP, ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(SP, ['create']),
		options: [...pageSettings, idempotencyOption()],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(SP, ['update']),
		options: [
			...pageSettings,
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{ displayName: 'Slug', name: 'slug', type: 'string', default: '' },
		],
	},
	simplifyField(SP, ['get', 'getAll']),
];

// ====================================================================
// Status Page Component
// ====================================================================

const SPC = 'statusPageComponent';

export const statusPageComponentOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [SPC] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description:
					'Add a component to a status page, backed by monitors (by ID or tag) or a third-party service. It goes last.',
				action: 'Create a status page component',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Remove a component from a status page',
				action: 'Delete a status page component',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a component of a status page',
				action: 'Get a status page component',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the components of a status page in display order',
				action: 'Get many status page components',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update a component. Lists you set replace the stored lists.',
				action: 'Update a status page component',
			},
		],
		default: 'getAll',
	},
];

const componentSettings: INodeProperties[] = [
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		default: '',
	},
	{
		displayName: 'Display Mode',
		name: 'displayMode',
		type: 'options',
		default: 'rolled_up',
		options: [
			{ name: 'Collapsible Group', value: 'collapsible_group' },
			{ name: 'Expanded', value: 'expanded', description: 'One row per monitor' },
			{ name: 'Rolled Up', value: 'rolled_up', description: 'One row for all monitors' },
		],
	},
	{
		displayName: 'Monitor Names or IDs',
		name: 'monitorIds',
		type: 'multiOptions',
		default: [],
		typeOptions: { loadOptionsMethod: 'getMonitors' },
		description:
			'Monitors behind the component. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Monitor Tags',
		name: 'monitorTags',
		type: 'string',
		default: '',
		placeholder: 'e.g. prod',
		description: 'Comma-separated. Monitors with these tags are included, also ones added later.',
	},
	{
		displayName: 'Public Cause',
		name: 'publicCause',
		type: 'options',
		default: 'hidden',
		options: [
			{ name: 'Cause', value: 'cause', description: 'Show a short cause during incidents' },
			{ name: 'Full', value: 'full', description: 'Show the cause with details' },
			{ name: 'Hidden', value: 'hidden' },
		],
	},
	{
		displayName: 'Third-Party Components',
		name: 'thirdPartyComponents',
		type: 'string',
		default: '',
		placeholder: 'e.g. API, Webhooks',
		description: 'Comma-separated component names of the third-party service (see Third-Party Service → Get)',
	},
	{
		displayName: 'Third-Party Service Slug',
		name: 'thirdPartyServiceSlug',
		type: 'string',
		default: '',
		placeholder: 'e.g. github',
		description: 'Mirror the status of a third-party service instead of monitors',
	},
];

export const statusPageComponentFields: INodeProperties[] = [
	statusPageLocator(SPC, ['create', 'delete', 'get', 'getAll', 'update']),
	simpleLocator(
		SPC,
		['delete', 'get', 'update'],
		'componentId',
		'Component',
		'searchStatusPageComponents',
		'The component of the status page',
	),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. API',
		displayOptions: show(SPC, ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(SPC, ['create']),
		options: [...componentSettings, idempotencyOption()],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(SPC, ['update']),
		options: [...componentSettings, { displayName: 'Name', name: 'name', type: 'string', default: '' }],
	},
];

// ====================================================================
// Announcement
// ====================================================================

const AN = 'announcement';

export const announcementOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [AN] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Publish an incident announcement on a status page',
				action: 'Create an announcement',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Remove an announcement from the public page',
				action: 'Delete an announcement',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve an announcement with its updates',
				action: 'Get an announcement',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of announcements of a status page, newest first',
				action: 'Get many announcements',
			},
			{
				name: 'Update',
				value: 'update',
				description:
					'Post an update (message and status; Resolved closes it) and/or edit the title, severity and affected components',
				action: 'Update an announcement',
			},
		],
		default: 'create',
	},
];

const announcementStatus: INodeProperties = {
	displayName: 'Status',
	name: 'status',
	type: 'options',
	default: 'investigating',
	options: [
		{ name: 'Identified', value: 'identified' },
		{ name: 'Investigating', value: 'investigating' },
		{ name: 'Monitoring', value: 'monitoring' },
		{ name: 'Resolved', value: 'resolved', description: 'Closes the announcement' },
	],
};

const announcementSeverity: INodeProperties = {
	displayName: 'Severity',
	name: 'severity',
	type: 'options',
	default: 'minor',
	options: [
		{ name: 'Critical', value: 'critical' },
		{ name: 'Major', value: 'major' },
		{ name: 'Minor', value: 'minor' },
	],
};

const affected: INodeProperties[] = [
	{
		displayName: 'Affected Component Names or IDs',
		name: 'affectedComponentIds',
		type: 'multiOptions',
		default: [],
		typeOptions: {
			loadOptionsMethod: 'getStatusPageComponents',
			loadOptionsDependsOn: ['statusPageId.value'],
		},
		description:
			'Components shown as affected. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Affected Monitor IDs',
		name: 'affectedMonitorIds',
		type: 'string',
		default: '',
		description: 'Comma-separated monitor IDs shown as affected',
	},
];

export const announcementFields: INodeProperties[] = [
	statusPageLocator(AN, ['create', 'delete', 'get', 'getAll', 'update']),
	simpleLocator(
		AN,
		['delete', 'get', 'update'],
		'announcementId',
		'Announcement',
		'searchAnnouncements',
		'The announcement on the status page',
	),
	{
		displayName: 'Title',
		name: 'title',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Elevated API error rates',
		displayOptions: show(AN, ['create']),
	},
	{
		displayName: 'Message',
		name: 'body',
		type: 'string',
		required: true,
		default: '',
		typeOptions: { rows: 4 },
		placeholder: 'e.g. We are looking into failed API requests in the EU region.',
		description: 'The first update shown on the status page',
		displayOptions: show(AN, ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(AN, ['create']),
		options: [...affected, idempotencyOption(), announcementSeverity, announcementStatus],
	},
	{
		displayName: 'Update Message',
		name: 'body',
		type: 'string',
		default: '',
		typeOptions: { rows: 4 },
		placeholder: 'e.g. A fix is rolling out.',
		description: 'Posts a new update on the announcement. Leave empty to only edit fields.',
		displayOptions: showV1(AN, ['update']),
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: showV1(AN, ['update']),
		options: [
			...affected,
			announcementSeverity,
			announcementStatus,
			{ displayName: 'Title', name: 'title', type: 'string', default: '' },
		],
	},
	optionsCollection(
		AN,
		['update'],
		[
			...affected,
			announcementSeverity,
			{
				...announcementStatus,
				description: 'The new status. Set it together with Update Message to post an update; Resolved closes the announcement.',
			},
			{ displayName: 'Title', name: 'title', type: 'string', default: '' },
			{
				displayName: 'Update Message',
				name: 'body',
				type: 'string',
				default: '',
				typeOptions: { rows: 4 },
				placeholder: 'e.g. A fix is rolling out.',
				description:
					'Posts a new update to the announcement timeline. A message and a Status go together; leave both out to only edit the other fields.',
			},
		],
		{ name: 'updateFields', displayName: 'Update Fields', placeholder: 'Add Field' },
	),
	...returnAllAndLimit(AN, ['getAll']),
	simplifyField(AN, ['get', 'getAll']),
];
