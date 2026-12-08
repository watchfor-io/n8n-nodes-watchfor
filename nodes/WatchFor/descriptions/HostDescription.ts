import type { INodeProperties } from 'n8n-workflow';
import {
	hostLocator,
	idempotencyField,
	idempotencyOption,
	notice,
	optionsCollection,
	returnAllAndLimit,
	show,
	showV1,
	simplifyField,
} from './common';

const R = 'host';

export const hostOperations: INodeProperties[] = [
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
					'Add a host and get its agent token (returned once), e.g. from a provisioning workflow',
				action: 'Create a host',
			},
			{
				name: 'Delete',
				value: 'delete',
				description:
					'Remove a host permanently: its token stops working and its monitor, rules and metric history are deleted',
				action: 'Delete a host',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a host with liveness and the latest CPU, memory and disk gauges',
				action: 'Get a host',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of hosts (servers running the WatchFor agent)',
				action: 'Get many hosts',
			},
			{
				name: 'Get Metrics',
				value: 'getMetrics',
				description: 'Retrieve metric time series of a host, such as CPU, memory, disk and network',
				action: 'Get metrics of a host',
			},
			{
				name: 'Rotate Token',
				value: 'rotateToken',
				description: 'Issue a new agent token for a host (returned once). The old one stops working within a minute.',
				action: 'Rotate the agent token of a host',
			},
		],
		default: 'getAll',
	},
];

const hostDescription: INodeProperties = {
	displayName: 'Description',
	name: 'description',
	type: 'string',
	default: '',
};

const range: INodeProperties = {
	displayName: 'Range',
	name: 'range',
	type: 'options',
	default: '24h',
	options: [
		{ name: 'Last 1 Hour', value: '1h' },
		{ name: 'Last 24 Hours', value: '24h' },
		{ name: 'Last 30 Days', value: '30d' },
		{ name: 'Last 6 Hours', value: '6h' },
		{ name: 'Last 7 Days', value: '7d' },
	],
};

export const hostFields: INodeProperties[] = [
	hostLocator(R, ['delete', 'get', 'getMetrics', 'rotateToken']),
	notice(
		R,
		['create', 'rotateToken'],
		'hostTokenNotice',
		'The output contains the agent token in plain text, shown only this once. Store it in a secret manager.',
	),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. web-1',
		displayOptions: show(R, ['create']),
	},
	{ ...hostDescription, displayOptions: showV1(R, ['create']) },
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
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'offline',
				options: [
					{ name: 'Never Reported', value: 'never' },
					{ name: 'Offline', value: 'offline' },
					{ name: 'Online', value: 'online' },
					{ name: 'Stale', value: 'stale' },
				],
			},
		],
	},
	simplifyField(R, ['get', 'getAll']),
	{
		displayName: 'Metrics',
		name: 'metrics',
		type: 'string',
		required: true,
		default: 'cpu.usage_pct,mem.used_pct,disk.used_pct',
		description:
			'Comma-separated metric names, 1–28. Examples: cpu.usage_pct, load.1, mem.used_pct, disk.used_pct, net.rx_bytes_per_s, sys.uptime_s. The full list is in the WatchFor Hosts docs.',
		displayOptions: show(R, ['getMetrics']),
	},
	{ ...range, displayOptions: showV1(R, ['getMetrics']) },
	idempotencyField(R, ['create', 'rotateToken']),

	// Version 2: optional parameters in collections
	optionsCollection(
		R,
		['create'],
		[
			{ ...hostDescription, placeholder: 'e.g. Edge proxy, Frankfurt', description: 'Free text about the host, e.g. its role' },
			idempotencyOption(),
		],
		{ name: 'additionalFields', displayName: 'Additional Fields', placeholder: 'Add Field' },
	),
	optionsCollection(R, ['rotateToken'], [idempotencyOption()]),
	optionsCollection(R, ['getMetrics'], [
		{ ...range, description: 'The time range of the series. Without this option WatchFor returns the last 24 hours.' },
	]),
];
