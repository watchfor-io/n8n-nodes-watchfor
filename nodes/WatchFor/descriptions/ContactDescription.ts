import type { INodeProperties } from 'n8n-workflow';
import { idempotencyOption, returnAllAndLimit, show, simpleLocator } from './common';

// ====================================================================
// Contact
// ====================================================================

const C = 'contact';

export const contactOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [C] } },
		options: [
			{ name: 'Create', value: 'create', description: 'Create a new contact that can receive alerts', action: 'Create a contact' },
			{ name: 'Delete', value: 'delete', description: 'Delete a contact permanently', action: 'Delete a contact' },
			{ name: 'Get', value: 'get', description: 'Retrieve a contact', action: 'Get a contact' },
			{ name: 'Get Many', value: 'getAll', description: 'Retrieve a list of contacts', action: 'Get many contacts' },
			{ name: 'Update', value: 'update', description: 'Update a contact', action: 'Update a contact' },
		],
		default: 'getAll',
	},
];

const groupsOption: INodeProperties = {
	displayName: 'Contact Group Names or IDs',
	name: 'groupIds',
	type: 'multiOptions',
	default: [],
	typeOptions: { loadOptionsMethod: 'getContactGroups' },
	description:
		'Groups the contact belongs to. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

export const contactFields: INodeProperties[] = [
	simpleLocator(C, ['delete', 'get', 'update'], 'contactId', 'Contact', 'searchContacts', 'The contact to use'),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Nathan Smith',
		displayOptions: show(C, ['create']),
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'e.g. nathan@example.com',
		required: true,
		default: '',
		displayOptions: show(C, ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(C, ['create']),
		options: [
			groupsOption,
			idempotencyOption(),
			{
				displayName: 'Phone',
				name: 'phone',
				type: 'string',
				default: '',
				placeholder: 'e.g. +37060000000',
				description: 'In international format, for SMS and voice alerts',
			},
		],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(C, ['update']),
		options: [
			groupsOption,
			{ displayName: 'Email', name: 'email', type: 'string', placeholder: 'e.g. nathan@example.com', default: '' },
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{ displayName: 'Phone', name: 'phone', type: 'string', default: '' },
		],
	},
	...returnAllAndLimit(C, ['getAll']),
];

// ====================================================================
// Contact Group
// ====================================================================

const G = 'contactGroup';

export const contactGroupOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [G] } },
		options: [
			{ name: 'Create', value: 'create', description: 'Create a new contact group', action: 'Create a contact group' },
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a contact group permanently. The default group and groups still in use cannot be deleted.',
				action: 'Delete a contact group',
			},
			{ name: 'Get', value: 'get', description: 'Retrieve a contact group with its members', action: 'Get a contact group' },
			{ name: 'Get Many', value: 'getAll', description: 'Retrieve a list of contact groups', action: 'Get many contact groups' },
			{ name: 'Update', value: 'update', description: 'Update a contact group', action: 'Update a contact group' },
		],
		default: 'getAll',
	},
];

const membersOption: INodeProperties = {
	displayName: 'Contact Names or IDs',
	name: 'contactIds',
	type: 'multiOptions',
	default: [],
	typeOptions: { loadOptionsMethod: 'getContacts' },
	description:
		'Members of the group. On update, replaces the members. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

export const contactGroupFields: INodeProperties[] = [
	simpleLocator(
		G,
		['delete', 'get', 'update'],
		'contactGroupId',
		'Contact Group',
		'searchContactGroups',
		'The contact group to use',
	),
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. On-call engineers',
		displayOptions: show(G, ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(G, ['create']),
		options: [
			membersOption,
			{ displayName: 'Description', name: 'description', type: 'string', default: '' },
			idempotencyOption(),
		],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(G, ['update']),
		options: [
			membersOption,
			{ displayName: 'Description', name: 'description', type: 'string', default: '' },
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
		],
	},
	...returnAllAndLimit(G, ['getAll']),
];
