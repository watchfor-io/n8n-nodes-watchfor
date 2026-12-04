import type {
	FieldType,
	IDataObject,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
	INodePropertyOptions,
	ResourceMapperField,
	ResourceMapperFields,
} from 'n8n-workflow';
import { DASHBOARD_URL } from './descriptions/common';
import { watchForApiRequest, watchForApiRequestAllItems } from './transport';

type Row = IDataObject;

function sortByName(options: INodePropertyOptions[]): INodePropertyOptions[] {
	return options.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function matches(filter: string | undefined, ...values: unknown[]): boolean {
	if (!filter) return true;
	const needle = filter.toLowerCase();
	return values.some((value) => String(value ?? '').toLowerCase().includes(needle));
}

function currentLocator(this: ILoadOptionsFunctions, name: string): string {
	const value = this.getCurrentNodeParameter(name, { extractValue: true });
	return value === undefined || value === null ? '' : String(value).trim();
}

/** Converts "followRedirects" / "timeout_seconds" to "Follow Redirects" / "Timeout Seconds". */
export function humanize(key: string): string {
	const spaced = key
		.replace(/[_-]+/g, ' ')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.trim();
	return spaced
		.split(/\s+/)
		.map((word) => (word.length <= 3 && word === word.toUpperCase() ? word : word[0].toUpperCase() + word.slice(1)))
		.join(' ');
}

async function monitorTypeCatalog(this: ILoadOptionsFunctions, type?: string): Promise<Row[]> {
	const response = (await watchForApiRequest.call(this, 'GET', '/meta/monitor-types', undefined, {
		type,
	})) as { data?: Row[] };
	return response.data ?? [];
}

async function monitorTypeOf(this: ILoadOptionsFunctions): Promise<string> {
	const operation = String(this.getCurrentNodeParameter('operation') ?? '');
	if (operation === 'create') {
		return String(this.getCurrentNodeParameter('type') ?? '');
	}
	const monitorId = currentLocator.call(this, 'monitorId');
	if (!monitorId) return '';
	const monitor = (await watchForApiRequest.call(this, 'GET', `/monitors/${encodeURIComponent(monitorId)}`)) as Row;
	return String(monitor.type ?? '');
}

const CONFIG_KEYS_WITH_OWN_FIELD = new Set(['notificationGroupIds']);

function fieldTypeOf(type: unknown): FieldType {
	switch (type) {
		case 'number':
		case 'integer':
			return 'number';
		case 'boolean':
			return 'boolean';
		case 'enum':
			return 'options';
		case 'array':
			return 'array';
		case 'object':
			return 'object';
		default:
			return 'string';
	}
}

export const loadOptions = {
	async getMonitorTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const types = await monitorTypeCatalog.call(this);
		return sortByName(
			types.map((type) => ({
				name: String(type.label ?? type.type),
				value: String(type.type),
				description: `${String(type.description ?? '')} Target: ${String(type.target_format ?? '')}`.trim(),
			})),
		);
	},

	async getMonitorTypesWithAll(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const types = await loadOptions.getMonitorTypes.call(this);
		return [{ name: 'All Types', value: '' }, ...types];
	},

	async getLocations(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const response = (await watchForApiRequest.call(this, 'GET', '/locations')) as { data?: Row[] };
		return sortByName(
			(response.data ?? []).map((location) => {
				const capabilities = Array.isArray(location.capabilities) ? location.capabilities.join(', ') : '';
				return {
					name: String(location.name),
					value: String(location.id),
					description: [location.region, capabilities].filter(Boolean).join(' · '),
				};
			}),
		);
	},

	async getLocationsWithAuto(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const locations = await loadOptions.getLocations.call(this);
		return [
			{ name: 'Automatic', value: '', description: 'WatchFor picks a location' },
			...locations,
		];
	},

	async getContactGroups(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const groups = await watchForApiRequestAllItems.call(this, '/contact-groups', {}, 500);
		return sortByName(
			groups.map((group) => ({
				name: `${String(group.name)}${group.is_default ? ' (default)' : ''}`,
				value: String(group.id),
				description: `${String(group.member_count ?? 0)} members`,
			})),
		);
	},

	async getContacts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const contacts = await watchForApiRequestAllItems.call(this, '/contacts', {}, 1000);
		return sortByName(
			contacts.map((contact) => ({
				name: String(contact.name),
				value: String(contact.id),
				description: String(contact.email ?? ''),
			})),
		);
	},

	async getMonitors(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const monitors = await watchForApiRequestAllItems.call(this, '/monitors', {}, 1000);
		return sortByName(
			monitors.map((monitor) => ({
				name: String(monitor.name),
				value: String(monitor.id),
				description: `${String(monitor.type)} · ${String(monitor.target ?? '')}`,
			})),
		);
	},

	async getDiagnostics(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const response = (await watchForApiRequest.call(this, 'GET', '/diagnostics')) as { data?: Row[] };
		return sortByName(
			(response.data ?? []).map((diagnostic) => {
				const allowance = (diagnostic.allowance ?? {}) as Row;
				const left =
					allowance.available === false
						? 'not on your plan'
						: allowance.remaining === null || allowance.remaining === undefined
							? 'no hourly cap'
							: `${String(allowance.remaining)} left this hour`;
				return {
					name: String(diagnostic.label ?? diagnostic.slug),
					value: String(diagnostic.slug),
					description: `${String(diagnostic.question ?? '')} (${left})`,
				};
			}),
		);
	},

	async getAlertMetrics(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const monitorId = currentLocator.call(this, 'monitorId');
		if (!monitorId) return [];
		const monitor = (await watchForApiRequest.call(this, 'GET', `/monitors/${encodeURIComponent(monitorId)}`)) as Row;
		const metrics = Array.isArray(monitor.available_metrics) ? (monitor.available_metrics as Row[]) : [];
		return metrics.map((metric) => ({
			name: String(metric.label ?? metric.metric),
			value: String(metric.metric),
			description: `${String(metric.metric)} · ${String(metric.value_type ?? '')} · e.g. ${String(
				metric.recommended_operator ?? '',
			)} ${String(metric.example_value ?? '')}`.trim(),
		}));
	},

	async getAlertOperators(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const operators = new Set<string>(['==', '!=', '>', '>=', '<', '<=']);
		const monitorId = currentLocator.call(this, 'monitorId');
		if (monitorId) {
			const monitor = (await watchForApiRequest.call(
				this,
				'GET',
				`/monitors/${encodeURIComponent(monitorId)}`,
			)) as Row;
			const catalog = (await watchForApiRequest.call(this, 'GET', '/meta/monitor-types', undefined, {
				type: String(monitor.type),
			})) as { operators?: string[] };
			for (const operator of catalog.operators ?? []) operators.add(operator);
			for (const metric of (monitor.available_metrics as Row[] | undefined) ?? []) {
				if (metric.recommended_operator) operators.add(String(metric.recommended_operator));
			}
		}
		const labels: Record<string, string> = {
			'==': 'Equals (==)',
			'!=': 'Not Equals (!=)',
			'>': 'Greater Than (>)',
			'>=': 'Greater Than or Equal (>=)',
			'<': 'Less Than (<)',
			'<=': 'Less Than or Equal (<=)',
			in_groups: 'In Groups',
			not_in_groups: 'Not in Groups',
		};
		return [...operators].map((operator) => ({ name: labels[operator] ?? operator, value: operator }));
	},

	async getStatusPageComponents(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const statusPageId = currentLocator.call(this, 'statusPageId');
		if (!statusPageId) return [];
		const response = (await watchForApiRequest.call(
			this,
			'GET',
			`/status-pages/${encodeURIComponent(statusPageId)}/components`,
			undefined,
			{ limit: 100 },
		)) as { data?: Row[] };
		return (response.data ?? []).map((component) => ({
			name: String(component.name),
			value: String(component.id),
		}));
	},
};

async function searchPaged(
	this: ILoadOptionsFunctions,
	endpoint: string,
	qs: IDataObject,
	paginationToken: string | undefined,
	toItem: (row: Row) => INodeListSearchItems,
	filter?: string,
	filterValues?: (row: Row) => unknown[],
): Promise<INodeListSearchResult> {
	const response = (await watchForApiRequest.call(this, 'GET', endpoint, undefined, {
		...qs,
		limit: 100,
		cursor: paginationToken,
	})) as { data?: Row[]; has_more?: boolean; next_cursor?: string | null };
	const rows = (response.data ?? []).filter((row) =>
		filterValues ? matches(filter, ...filterValues(row)) : true,
	);
	return {
		results: rows.map(toItem),
		paginationToken: response.has_more && response.next_cursor ? response.next_cursor : undefined,
	};
}

export const listSearch = {
	async searchMonitors(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		return searchPaged.call(this, '/monitors', { q: filter }, paginationToken, (monitor) => ({
			name: `${String(monitor.name)} (${String(monitor.type)}, ${String(monitor.status)})`,
			value: String(monitor.id),
			url: `${DASHBOARD_URL}/monitors/${String(monitor.id)}`,
		}));
	},

	async searchIncidents(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		return searchPaged.call(
			this,
			'/incidents',
			{},
			paginationToken,
			(incident) => {
				const monitor = (incident.monitor ?? {}) as Row;
				return {
					name: `#${String(incident.id)} ${String(incident.status)} · ${String(monitor.name ?? '')}: ${String(
						incident.message ?? '',
					)}`.slice(0, 140),
					value: String(incident.id),
					url: `${DASHBOARD_URL}/incidents/${String(incident.id)}`,
				};
			},
			filter,
			(incident) => [incident.id, incident.message, (incident.monitor as Row | null)?.name],
		);
	},

	async searchStatusPages(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
		const response = (await watchForApiRequest.call(this, 'GET', '/status-pages')) as { data?: Row[] };
		return {
			results: (response.data ?? [])
				.filter((page) => matches(filter, page.name, page.slug))
				.map((page) => ({
					name: String(page.name),
					value: String(page.id),
					url: `${DASHBOARD_URL}/status-pages/${String(page.id)}`,
				})),
		};
	},

	async searchHosts(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		return searchPaged.call(
			this,
			'/hosts',
			{},
			paginationToken,
			(host) => ({
				name: `${String(host.name)} (${String(host.status)})`,
				value: String(host.id),
				url: `${DASHBOARD_URL}/hosts/${String(host.id)}`,
			}),
			filter,
			(host) => [host.name, host.host_id],
		);
	},

	async searchMaintenanceWindows(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		return searchPaged.call(
			this,
			'/maintenance-windows',
			{},
			paginationToken,
			(window) => ({
				name: `${String(window.name)} (${String(window.state)}, ${String(window.starts_at)})`,
				value: String(window.id),
			}),
			filter,
			(window) => [window.name],
		);
	},

	async searchContacts(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		return searchPaged.call(
			this,
			'/contacts',
			{},
			paginationToken,
			(contact) => ({ name: `${String(contact.name)} <${String(contact.email)}>`, value: String(contact.id) }),
			filter,
			(contact) => [contact.name, contact.email],
		);
	},

	async searchContactGroups(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		return searchPaged.call(
			this,
			'/contact-groups',
			{},
			paginationToken,
			(group) => ({ name: String(group.name), value: String(group.id) }),
			filter,
			(group) => [group.name],
		);
	},

	async searchAnnouncements(this: ILoadOptionsFunctions, filter?: string, paginationToken?: string): Promise<INodeListSearchResult> {
		const statusPageId = currentLocator.call(this, 'statusPageId');
		if (!statusPageId) return { results: [] };
		return searchPaged.call(
			this,
			`/status-pages/${encodeURIComponent(statusPageId)}/announcements`,
			{},
			paginationToken,
			(announcement) => ({
				name: `${String(announcement.title)} (${String(announcement.status)})`,
				value: String(announcement.id),
			}),
			filter,
			(announcement) => [announcement.title],
		);
	},

	async searchStatusPageComponents(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
		const options = await loadOptions.getStatusPageComponents.call(this);
		return {
			results: options
				.filter((option) => matches(filter, option.name))
				.map((option) => ({ name: String(option.name), value: String(option.value) })),
		};
	},

	async searchAlertRules(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
		const monitorId = currentLocator.call(this, 'monitorId');
		if (!monitorId) return { results: [] };
		const response = (await watchForApiRequest.call(
			this,
			'GET',
			`/monitors/${encodeURIComponent(monitorId)}/alert-rules`,
		)) as { data?: Row[] };
		return {
			results: (response.data ?? [])
				.filter((rule) => matches(filter, rule.name, rule.metric))
				.map((rule) => ({
					name: `${String(rule.name)} (${String(rule.metric)} ${String(rule.operator)} ${String(rule.value)})`,
					value: String(rule.id),
				})),
		};
	},

	async searchThirdPartyServices(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
		const response = (await watchForApiRequest.call(this, 'GET', '/third-party-services', undefined, {
			q: filter,
			limit: 100,
		})) as { data?: Row[] };
		return {
			results: (response.data ?? []).map((service) => ({
				name: `${String(service.name)} (${String(service.category ?? '')})`,
				value: String(service.slug),
				url: typeof service.status_page_url === 'string' ? service.status_page_url : undefined,
			})),
		};
	},
};

export const resourceMapping = {
	async getMonitorConfigFields(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
		const type = await monitorTypeOf.call(this);
		if (!type) {
			const updating = String(this.getCurrentNodeParameter('operation') ?? '') === 'update';
			return {
				fields: [],
				emptyFieldsNotice: updating
					? 'Pick the monitor first: its type decides which config fields exist.'
					: 'Select a monitor type first.',
			};
		}
		const catalog = await monitorTypeCatalog.call(this, type);
		const configFields = ((catalog[0]?.config_fields as Row[] | undefined) ?? []).filter(
			(field) => !CONFIG_KEYS_WITH_OWN_FIELD.has(String(field.key)),
		);
		const fields: ResourceMapperField[] = configFields.map((field) => {
			const fieldType = fieldTypeOf(field.type);
			const mapped: ResourceMapperField = {
				id: String(field.key),
				displayName: `${humanize(String(field.key))}${field.secret ? ' (Secret)' : ''}`,
				required: false,
				defaultMatch: false,
				canBeUsedToMatch: false,
				display: true,
				// Hidden until added, so only the fields the user picks are sent.
				removed: true,
				type: fieldType,
			};
			if (fieldType === 'options' && Array.isArray(field.enum)) {
				mapped.options = (field.enum as unknown[]).map((value) => ({
					name: String(value),
					value: String(value),
				}));
			}
			if (
				field.default !== undefined &&
				(typeof field.default === 'string' || typeof field.default === 'number' || typeof field.default === 'boolean')
			) {
				mapped.defaultValue = field.default;
			}
			return mapped;
		});
		return { fields };
	},

	async getDiagnosticOptionFields(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
		const slug = String(this.getCurrentNodeParameter('diagnostic') ?? '');
		if (!slug) return { fields: [], emptyFieldsNotice: 'Select a diagnostic first.' };
		const response = (await watchForApiRequest.call(this, 'GET', '/diagnostics')) as { data?: Row[] };
		const diagnostic = (response.data ?? []).find((row) => row.slug === slug);
		const schema = (diagnostic?.options ?? {}) as Row;
		const properties = (schema.properties ?? {}) as Record<string, Row>;
		const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
		const fields: ResourceMapperField[] = Object.entries(properties).map(([key, property]) => {
			const fieldType = Array.isArray(property.enum) ? 'options' : fieldTypeOf(property.type);
			const mapped: ResourceMapperField = {
				id: key,
				displayName: humanize(key),
				required: required.has(key),
				defaultMatch: false,
				canBeUsedToMatch: false,
				display: true,
				removed: !required.has(key),
				type: fieldType,
			};
			if (fieldType === 'options' && Array.isArray(property.enum)) {
				mapped.options = (property.enum as unknown[]).map((value) => ({
					name: String(value),
					value: String(value),
				}));
			}
			if (
				property.default !== undefined &&
				(typeof property.default === 'string' ||
					typeof property.default === 'number' ||
					typeof property.default === 'boolean')
			) {
				mapped.defaultValue = property.default;
			}
			return mapped;
		});
		return fields.length
			? { fields }
			: { fields: [], emptyFieldsNotice: 'This check has no options. Only the target is needed.' };
	},
};
