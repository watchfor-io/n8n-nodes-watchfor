import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	compact,
	getIncidentId,
	getLocatorValue,
	parseJsonObject,
	simplifyAnnouncement,
	simplifyCheck,
	simplifyDiagnosis,
	simplifyDiagnosticRun,
	simplifyHost,
	simplifyIncident,
	simplifyMaintenanceWindow,
	simplifyMonitor,
	simplifyStatusPage,
	toIsoDate,
	toList,
} from './helpers';
import { watchForApiRequest, watchForApiRequestAllItems } from './transport';

export type OperationResult = IDataObject | IDataObject[];
type Handler = (this: IExecuteFunctions, i: number) => Promise<OperationResult>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const enc = encodeURIComponent;

// --------------------------------------------------------------------
// Shared helpers
// --------------------------------------------------------------------

/** The Idempotency Key from a collection (Additional Fields or Options). */
function idempotencyKey(this: IExecuteFunctions, i: number, fromCollection: IDataObject): string | undefined {
	const key = fromCollection.idempotencyKey;
	return typeof key === 'string' && key ? key : undefined;
}

/** Node version 1 kept some optional parameters at the top level of the form. */
function isVersion1(this: IExecuteFunctions): boolean {
	return (this.getNode().typeVersion ?? 1) < 2;
}

/**
 * Optional parameters of an operation. From node version 2 they are read from the named
 * collection, and an option the user did not add is left out so WatchFor applies its default.
 * Version 1 reads the same names from the top level with their version 1 defaults, so saved
 * workflows keep sending exactly what they sent before.
 */
function optionalParameters(
	this: IExecuteFunctions,
	i: number,
	collection: string,
	version1Defaults: IDataObject,
): IDataObject {
	if (!isVersion1.call(this)) return this.getNodeParameter(collection, i, {}) as IDataObject;
	const values: IDataObject = {};
	for (const [name, fallback] of Object.entries(version1Defaults)) {
		values[name] = this.getNodeParameter(name, i, fallback) as IDataObject[string];
	}
	return values;
}

/** Optional parameters that are only an Idempotency Key (Options in version 2, top level in 1). */
function keyOnly(this: IExecuteFunctions, i: number): string | undefined {
	return idempotencyKey.call(this, i, optionalParameters.call(this, i, 'options', { idempotencyKey: '' }));
}

async function listOrLimit(
	this: IExecuteFunctions,
	i: number,
	endpoint: string,
	qs: IDataObject = {},
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
	return watchForApiRequestAllItems.call(this, endpoint, qs, limit, { itemIndex: i });
}

/** For list endpoints without a cursor: one request, then apply Return All / Limit locally. */
async function listOnce(
	this: IExecuteFunctions,
	i: number,
	endpoint: string,
	qs: IDataObject = {},
	paged = true,
): Promise<IDataObject[]> {
	const returnAll = paged ? (this.getNodeParameter('returnAll', i, false) as boolean) : true;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
	const response = (await watchForApiRequest.call(this, 'GET', endpoint, undefined, qs, { itemIndex: i })) as {
		data?: IDataObject[];
	};
	const rows = Array.isArray(response?.data) ? response.data : [];
	return limit === undefined ? rows : rows.slice(0, limit);
}

function simplifyIf(this: IExecuteFunctions, i: number, rows: IDataObject[], fn: (row: IDataObject) => IDataObject): IDataObject[] {
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	return simplify ? rows.map(fn) : rows;
}

function deleted(id: string, response?: unknown): IDataObject {
	const body = (response && typeof response === 'object' ? response : {}) as IDataObject;
	return { deleted: true, id, ...body };
}

/**
 * Reads a resourceMapper parameter and returns only the values the user filled in.
 * Strings are decoded as JSON only for fields the catalog types as array or object; a string
 * field such as an HTTP request body that happens to hold JSON text is sent as text.
 */
function mappedValues(this: IExecuteFunctions, name: string, i: number): IDataObject {
	let parameter: { value?: IDataObject | null; schema?: Array<{ id: string; type?: string }> } | undefined;
	try {
		parameter = this.getNodeParameter(name, i, { value: null }) as typeof parameter;
	} catch {
		return {};
	}
	const values = parameter?.value ?? {};
	const structured = new Set(
		(parameter?.schema ?? []).filter((field) => field.type === 'array' || field.type === 'object').map((field) => field.id),
	);
	const result: IDataObject = {};
	for (const [key, raw] of Object.entries(values)) {
		if (raw === undefined || raw === null || raw === '') continue;
		let value: unknown = raw;
		if (typeof raw === 'string' && structured.has(key)) {
			try {
				value = JSON.parse(raw);
			} catch {
				throw new NodeOperationError(this.getNode(), `'${key}' is not valid JSON`, {
					itemIndex: i,
					description: `This config field takes a JSON ${raw.trim().startsWith('{') ? 'object' : 'list'}, e.g. ["200", "204"].`,
				});
			}
		}
		result[key] = value as IDataObject[keyof IDataObject];
	}
	return result;
}

const locationCache = new WeakMap<object, Promise<IDataObject[]>>();

/** Accepts location IDs or names ("Frankfurt", "London, United Kingdom") and returns IDs. */
async function resolveLocations(this: IExecuteFunctions, i: number, values: string[]): Promise<string[]> {
	if (values.every((value) => UUID_RE.test(value))) return values;
	let pending = locationCache.get(this);
	if (!pending) {
		pending = watchForApiRequest
			.call(this, 'GET', '/locations', undefined, undefined, { itemIndex: i })
			.then((response) => (response.data as IDataObject[] | undefined) ?? []);
		locationCache.set(this, pending);
	}
	const locations = await pending;
	return values.map((value) => {
		if (UUID_RE.test(value)) return value;
		const needle = value.toLowerCase();
		const exact = locations.find((location) => String(location.name).toLowerCase() === needle);
		const partial = locations.filter((location) =>
			[location.name, location.city, location.country, location.country_code]
				.map((v) => String(v ?? '').toLowerCase())
				.some((v) => v === needle || v.startsWith(needle)),
		);
		const match = exact ?? (partial.length === 1 ? partial[0] : undefined);
		if (!match) {
			const names = locations.map((location) => String(location.name)).join(', ');
			throw new NodeOperationError(
				this.getNode(),
				partial.length > 1
					? `Location "${value}" matches more than one location`
					: `No WatchFor location matches "${value}"`,
				{ itemIndex: i, description: `Use a location ID or one of: ${names}` },
			);
		}
		return String(match.id);
	});
}

function locationList(value: unknown): string[] {
	return toList(value);
}

// --------------------------------------------------------------------
// Monitor
// --------------------------------------------------------------------

async function monitorConfig(this: IExecuteFunctions, i: number, extra: IDataObject): Promise<IDataObject | undefined> {
	const mapped = mappedValues.call(this, 'config', i);
	const json = parseJsonObject(this.getNode(), extra.configJson, 'Config (JSON)', i);
	const config: IDataObject = { ...mapped, ...json };
	const groups = toList(extra.contactGroupIds);
	if (groups.length) config.notificationGroupIds = groups;
	return Object.keys(config).length ? config : undefined;
}

const monitor: Record<string, Handler> = {
	async create(i) {
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const type = this.getNodeParameter('type', i) as string;
		const target = (this.getNodeParameter('target', i, '') as string).trim();
		// Which types need locations is the API's call (heartbeat, ports and safe browsing place
		// themselves); a missing list comes back as a 400 that names the field.
		const locations = await resolveLocations.call(this, i, locationList(this.getNodeParameter('locations', i, [])));
		const body: IDataObject = compact({
			name: this.getNodeParameter('name', i) as string,
			type,
			target: target || (type === 'heartbeat' ? 'heartbeat' : undefined),
			interval: additional.interval ? (additional.interval as number) : undefined,
			locations: locations.length ? locations : undefined,
			schedulingStrategy: additional.schedulingStrategy,
			description: additional.description,
			cloneFromMonitorId: additional.cloneFromMonitorId,
			isPaused: additional.isPaused === true ? true : undefined,
		});
		const tags = toList(additional.tags);
		if (tags.length) body.tags = tags;
		const config = await monitorConfig.call(this, i, additional);
		if (config) body.config = config;
		return watchForApiRequest.call(this, 'POST', '/monitors', body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const body: IDataObject = compact({
			name: fields.name,
			target: fields.target,
			description: fields.description,
			interval: fields.interval,
			schedulingStrategy: fields.schedulingStrategy,
		});
		if (fields.locations !== undefined) {
			const locations = await resolveLocations.call(this, i, locationList(fields.locations));
			if (locations.length) body.locations = locations;
		}
		if (fields.tags !== undefined) body.tags = toList(fields.tags);
		const config = await monitorConfig.call(this, i, fields);
		if (config) body.config = config;
		if (Object.keys(body).length === 0) {
			throw new NodeOperationError(this.getNode(), 'Nothing to update', {
				itemIndex: i,
				description: "Add at least one field under 'Update Fields' or 'Config Fields'.",
			});
		}
		return watchForApiRequest.call(this, 'PATCH', `/monitors/${enc(id)}`, body, undefined, { itemIndex: i });
	},

	async delete(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const response = await watchForApiRequest.call(this, 'DELETE', `/monitors/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(id, response);
	},

	async get(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const response = (await watchForApiRequest.call(this, 'GET', `/monitors/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		})) as IDataObject;
		return simplifyIf.call(this, i, [response], simplifyMonitor)[0];
	},

	async getAll(i) {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const rows = await listOrLimit.call(this, i, '/monitors', compact(filters));
		return simplifyIf.call(this, i, rows, simplifyMonitor);
	},

	async getTypes(i) {
		const type = isVersion1.call(this)
			? (this.getNodeParameter('typeFilter', i, '') as string)
			: String((this.getNodeParameter('typeFilters', i, {}) as IDataObject).type ?? '');
		const response = (await watchForApiRequest.call(this, 'GET', '/meta/monitor-types', undefined, { type }, {
			itemIndex: i,
		})) as { data?: IDataObject[]; operators?: string[] };
		return (response.data ?? []).map((row) => ({ ...row, operators: response.operators ?? [] }));
	},

	async getUptime(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const options = optionalParameters.call(this, i, 'options', { period: '30d', series: false });
		return watchForApiRequest.call(
			this,
			'GET',
			`/monitors/${enc(id)}/uptime`,
			undefined,
			compact({ period: options.period, series: options.series === true ? 'true' : undefined }),
			{ itemIndex: i },
		);
	},

	async getChecks(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const filters = this.getNodeParameter('checkFilters', i, {}) as IDataObject;
		const qs: IDataObject = { hours: filters.hours };
		if (filters.success === 'failed') qs.success = 'false';
		if (filters.success === 'passed') qs.success = 'true';
		const includeLocations = optionalParameters.call(this, i, 'options', { includeLocations: false }).includeLocations === true;
		const rows = await listOrLimit.call(this, i, `/monitors/${enc(id)}/checks`, qs);
		const output = simplifyIf.call(this, i, rows, simplifyCheck);
		if (!includeLocations) return output;
		const breakdown = (await watchForApiRequest.call(
			this,
			'GET',
			`/monitors/${enc(id)}/checks`,
			undefined,
			{ ...qs, limit: 1 },
			{ itemIndex: i },
		)) as { locations?: IDataObject[] };
		return [
			...output,
			...(breakdown.locations ?? []).map((location) => ({ object: 'location_breakdown', ...location })),
		];
	},

	async getCheck(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const runId = (this.getNodeParameter('runId', i) as string).trim();
		return watchForApiRequest.call(this, 'GET', `/monitors/${enc(id)}/checks/${enc(runId)}`, undefined, undefined, {
			itemIndex: i,
		});
	},

	async pause(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const response = (await watchForApiRequest.call(this, 'POST', `/monitors/${enc(id)}/pause`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		})) as IDataObject;
		return simplifyMonitor(response);
	},

	async resume(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const response = (await watchForApiRequest.call(this, 'POST', `/monitors/${enc(id)}/resume`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		})) as IDataObject;
		return {
			...simplifyMonitor(response),
			check_queued: response.check_queued ?? null,
			next_check_at: response.next_check_at ?? null,
		};
	},

	async checkNow(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		return watchForApiRequest.call(this, 'POST', `/monitors/${enc(id)}/check-now`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},

	async setExpectedChange(i) {
		const id = getLocatorValue.call(this, 'monitorId', i);
		const options = optionalParameters.call(this, i, 'options', { window: 15, note: '', idempotencyKey: '' });
		const note = String(options.note ?? '').trim();
		return watchForApiRequest.call(
			this,
			'POST',
			`/monitors/${enc(id)}/expected-change`,
			compact({ window: options.window as number | undefined, note: note || undefined }),
			undefined,
			{ itemIndex: i, idempotencyKey: idempotencyKey.call(this, i, options) },
		);
	},

	async bulkAction(i) {
		const ids = toList(this.getNodeParameter('monitorIds', i));
		if (ids.length === 0 || ids.length > 100) {
			throw new NodeOperationError(this.getNode(), "'Monitor IDs' must hold 1 to 100 IDs", {
				itemIndex: i,
				description: `Got ${ids.length}. Split larger sets with a Loop Over Items node.`,
			});
		}
		return watchForApiRequest.call(
			this,
			'POST',
			'/monitors/bulk',
			{ action: this.getNodeParameter('bulkAction', i) as string, ids },
			undefined,
			{ itemIndex: i, idempotencyKey: keyOnly.call(this, i) },
		);
	},
};

// --------------------------------------------------------------------
// Incident
// --------------------------------------------------------------------

const incident: Record<string, Handler> = {
	async get(i) {
		const id = getIncidentId.call(this, i);
		const response = (await watchForApiRequest.call(this, 'GET', `/incidents/${id}`, undefined, undefined, {
			itemIndex: i,
		})) as IDataObject;
		return simplifyIf.call(this, i, [response], simplifyIncident)[0];
	},

	async getAll(i) {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const qs = compact({
			status: filters.status,
			severity: filters.severity,
			monitor_id: filters.monitorId,
			since: toIsoDate(filters.since),
			until: toIsoDate(filters.until),
		});
		const rows = await listOrLimit.call(this, i, '/incidents', qs);
		return simplifyIf.call(this, i, rows, simplifyIncident);
	},

	async acknowledge(i) {
		const id = getIncidentId.call(this, i);
		return watchForApiRequest.call(this, 'POST', `/incidents/${id}/acknowledge`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},

	async resolve(i) {
		const id = getIncidentId.call(this, i);
		return watchForApiRequest.call(this, 'POST', `/incidents/${id}/resolve`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},

	async exclude(i) {
		const id = getIncidentId.call(this, i);
		const options = optionalParameters.call(this, i, 'options', { reason: '', idempotencyKey: '' });
		const reason = String(options.reason ?? '').trim();
		return watchForApiRequest.call(this, 'POST', `/incidents/${id}/exclude`, compact({ reason }), undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, options),
		});
	},

	async include(i) {
		const id = getIncidentId.call(this, i);
		return watchForApiRequest.call(this, 'POST', `/incidents/${id}/include`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},

	async markMaintenance(i) {
		const id = getIncidentId.call(this, i);
		return watchForApiRequest.call(this, 'POST', `/incidents/${id}/mark-maintenance`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},

	async getPostmortem(i) {
		const id = getIncidentId.call(this, i);
		return watchForApiRequest.call(this, 'GET', `/incidents/${id}/postmortem`, undefined, undefined, { itemIndex: i });
	},

	async updatePostmortem(i) {
		const id = getIncidentId.call(this, i);
		const fields = this.getNodeParameter('postmortemFields', i, {}) as IDataObject;
		const sectionKeys = [
			'summary',
			'impact',
			'root_cause',
			'detection',
			'resolution',
			'what_went_well',
			'what_could_have_gone_better',
		];
		const sections = compact(Object.fromEntries(sectionKeys.map((key) => [key, fields[key]])));
		const body: IDataObject = compact({
			title: fields.title,
			severity: fields.severity,
			root_cause_category: fields.root_cause_category,
			status: fields.status,
		});
		if (Object.keys(sections).length) body.sections = sections;
		const timeline = ((fields.addTimeline as IDataObject | undefined)?.entry as IDataObject[] | undefined) ?? [];
		if (timeline.length) {
			body.add_timeline = timeline
				.filter((entry) => entry.text)
				.map((entry) => ({ at: toIsoDate(entry.at) ?? new Date().toISOString(), text: entry.text }));
		}
		const actionItems = ((fields.addActionItems as IDataObject | undefined)?.item as IDataObject[] | undefined) ?? [];
		if (actionItems.length) {
			body.add_action_items = actionItems
				.filter((item) => item.title)
				.map((item) => compact({ title: item.title, due_date: item.due_date ? String(item.due_date).slice(0, 10) : undefined }));
		}
		return watchForApiRequest.call(this, 'PATCH', `/incidents/${id}/postmortem`, body, undefined, { itemIndex: i });
	},

	async getStats(i) {
		const options = optionalParameters.call(this, i, 'options', { period: '30d' });
		return watchForApiRequest.call(this, 'GET', '/incidents/stats', undefined, compact({ period: options.period }), {
			itemIndex: i,
		});
	},
};

// --------------------------------------------------------------------
// Diagnostic
// --------------------------------------------------------------------

const diagnostic: Record<string, Handler> = {
	async getAll(i) {
		const response = (await watchForApiRequest.call(this, 'GET', '/diagnostics', undefined, undefined, {
			itemIndex: i,
		})) as { data?: IDataObject[]; location_select?: boolean; locations_available?: number };
		const rows = response.data ?? [];
		const simplify = this.getNodeParameter('simplify', i, true) as boolean;
		if (!simplify) return rows;
		return rows.map((row) => {
			const allowance = (row.allowance ?? {}) as IDataObject;
			const target = (row.target ?? {}) as IDataObject;
			return {
				slug: row.slug,
				label: row.label,
				question: row.question,
				target: target.description,
				location_aware: row.location_aware,
				available: allowance.available,
				remaining: allowance.remaining,
				limit: allowance.limit,
				location_select: response.location_select ?? null,
			};
		});
	},

	async run(i) {
		const slug = this.getNodeParameter('diagnostic', i) as string;
		const target = (this.getNodeParameter('target', i) as string).trim();
		const runOptions = optionalParameters.call(this, i, 'options', { locationId: '', optionsJson: '{}', idempotencyKey: '' });
		const locationId = String(runOptions.locationId ?? '');
		// Version 1 named the Check Options mapper "options"; version 2 uses that name for the
		// Options collection and calls the mapper checkOptions.
		const v1 = isVersion1.call(this);
		const options = {
			...mappedValues.call(this, v1 ? 'options' : 'checkOptions', i),
			...parseJsonObject(this.getNode(), runOptions.optionsJson, v1 ? 'Options (JSON)' : 'Check Options (JSON)', i),
		};
		const body: IDataObject = { target };
		if (Object.keys(options).length) body.options = options;
		if (locationId) {
			const [resolved] = await resolveLocations.call(this, i, [locationId]);
			body.location_id = resolved;
		}
		const response = await watchForApiRequest.call(this, 'POST', `/diagnostics/${enc(slug)}`, body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, runOptions),
		});
		return simplifyIf.call(this, i, [response], simplifyDiagnosticRun)[0];
	},

	async diagnoseTarget(i) {
		const target = (this.getNodeParameter('target', i) as string).trim();
		const options = optionalParameters.call(this, i, 'options', { maxLocations: 3, locationIds: [], idempotencyKey: '' });
		const locationIds = await resolveLocations.call(this, i, toList(options.locationIds));
		const body: IDataObject = compact({ target, max_locations: options.maxLocations as number | undefined });
		if (locationIds.length) body.location_ids = locationIds;
		const response = await watchForApiRequest.call(this, 'POST', '/diagnostics/diagnose-target', body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, options),
		});
		return simplifyIf.call(this, i, [response], simplifyDiagnosis)[0];
	},
};

// --------------------------------------------------------------------
// Maintenance window
// --------------------------------------------------------------------

function windowTargets(fields: IDataObject): IDataObject {
	const out: IDataObject = {};
	if (fields.monitorIds !== undefined) out.monitorIds = toList(fields.monitorIds);
	if (fields.monitorTags !== undefined) out.monitorTags = toList(fields.monitorTags);
	return out;
}

const maintenanceWindow: Record<string, Handler> = {
	async create(i) {
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body: IDataObject = {
			...compact({
				name: this.getNodeParameter('name', i) as string,
				startsAt: toIsoDate(this.getNodeParameter('startsAt', i)),
				durationMinutes: this.getNodeParameter('durationMinutes', i) as number,
				description: additional.description,
				timezone: additional.timezone,
				recurrence: additional.recurrence,
				recurrenceUntil: toIsoDate(additional.recurrenceUntil),
				suppressAlerts: additional.suppressAlerts,
				markMaintenance: additional.markMaintenance,
				excludeFromSla: additional.excludeFromSla,
			}),
			...windowTargets(additional),
		};
		return watchForApiRequest.call(this, 'POST', '/maintenance-windows', body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const id = getLocatorValue.call(this, 'maintenanceWindowId', i);
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const body: IDataObject = {
			...compact({
				name: fields.name,
				description: fields.description,
				startsAt: toIsoDate(fields.startsAt),
				durationMinutes: fields.durationMinutes,
				suppressAlerts: fields.suppressAlerts,
				excludeFromSla: fields.excludeFromSla,
				enabled: fields.enabled,
			}),
			...windowTargets(fields),
		};
		return watchForApiRequest.call(this, 'PATCH', `/maintenance-windows/${enc(id)}`, body, undefined, { itemIndex: i });
	},

	async delete(i) {
		const id = getLocatorValue.call(this, 'maintenanceWindowId', i);
		const response = await watchForApiRequest.call(this, 'DELETE', `/maintenance-windows/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(id, response);
	},

	async complete(i) {
		const id = getLocatorValue.call(this, 'maintenanceWindowId', i);
		return watchForApiRequest.call(this, 'POST', `/maintenance-windows/${enc(id)}/complete`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},

	async get(i) {
		const id = getLocatorValue.call(this, 'maintenanceWindowId', i);
		const response = (await watchForApiRequest.call(this, 'GET', `/maintenance-windows/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		})) as IDataObject;
		return simplifyIf.call(this, i, [response], simplifyMaintenanceWindow)[0];
	},

	async getAll(i) {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const rows = await listOrLimit.call(this, i, '/maintenance-windows', compact(filters));
		return simplifyIf.call(this, i, rows, simplifyMaintenanceWindow);
	},
};

// --------------------------------------------------------------------
// Status page, component, announcement
// --------------------------------------------------------------------

function pageBody(fields: IDataObject): IDataObject {
	return compact({
		name: fields.name,
		slug: fields.slug,
		description: fields.description,
		isPublic: fields.isPublic,
		password: fields.password,
		autoPublishIncidents: fields.autoPublishIncidents,
		dimUntrackedDays: fields.dimUntrackedDays,
		theme: fields.theme,
		logoPosition: fields.logoPosition,
	});
}

const statusPage: Record<string, Handler> = {
	async create(i) {
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body = pageBody({
			...additional,
			name: this.getNodeParameter('name', i) as string,
			slug: this.getNodeParameter('slug', i) as string,
		});
		return watchForApiRequest.call(this, 'POST', '/status-pages', body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const id = getLocatorValue.call(this, 'statusPageId', i);
		const body = pageBody(this.getNodeParameter('updateFields', i, {}) as IDataObject);
		return watchForApiRequest.call(this, 'PATCH', `/status-pages/${enc(id)}`, body, undefined, { itemIndex: i });
	},

	async delete(i) {
		const id = getLocatorValue.call(this, 'statusPageId', i);
		const response = await watchForApiRequest.call(this, 'DELETE', `/status-pages/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(id, response);
	},

	async get(i) {
		const id = getLocatorValue.call(this, 'statusPageId', i);
		const response = (await watchForApiRequest.call(this, 'GET', `/status-pages/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		})) as IDataObject;
		return simplifyIf.call(this, i, [response], simplifyStatusPage)[0];
	},

	async getAll(i) {
		const rows = await listOnce.call(this, i, '/status-pages', {}, false);
		return simplifyIf.call(this, i, rows, simplifyStatusPage);
	},
};

function componentBody(fields: IDataObject): IDataObject {
	const body: IDataObject = compact({
		name: fields.name,
		description: fields.description,
		displayMode: fields.displayMode,
		publicCause: fields.publicCause,
		thirdPartyServiceSlug: fields.thirdPartyServiceSlug,
	});
	if (fields.monitorIds !== undefined) body.monitorIds = toList(fields.monitorIds);
	if (fields.monitorTags !== undefined) body.monitorTags = toList(fields.monitorTags);
	if (fields.thirdPartyComponents !== undefined) body.thirdPartyComponents = toList(fields.thirdPartyComponents);
	return body;
}

const statusPageComponent: Record<string, Handler> = {
	async create(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body = componentBody({ ...additional, name: this.getNodeParameter('name', i) as string });
		return watchForApiRequest.call(this, 'POST', `/status-pages/${enc(pageId)}/components`, body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const id = getLocatorValue.call(this, 'componentId', i);
		const body = componentBody(this.getNodeParameter('updateFields', i, {}) as IDataObject);
		return watchForApiRequest.call(this, 'PATCH', `/status-pages/${enc(pageId)}/components/${enc(id)}`, body, undefined, {
			itemIndex: i,
		});
	},

	async delete(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const id = getLocatorValue.call(this, 'componentId', i);
		const response = await watchForApiRequest.call(
			this,
			'DELETE',
			`/status-pages/${enc(pageId)}/components/${enc(id)}`,
			undefined,
			undefined,
			{ itemIndex: i },
		);
		return deleted(id, response);
	},

	async get(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const id = getLocatorValue.call(this, 'componentId', i);
		return watchForApiRequest.call(this, 'GET', `/status-pages/${enc(pageId)}/components/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
	},

	async getAll(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		return listOnce.call(this, i, `/status-pages/${enc(pageId)}/components`, { limit: 100 }, false);
	},
};

function announcementBody(fields: IDataObject): IDataObject {
	const body: IDataObject = compact({
		title: fields.title,
		body: fields.body,
		status: fields.status,
		severity: fields.severity,
	});
	if (fields.affectedComponentIds !== undefined) body.affectedComponentIds = toList(fields.affectedComponentIds);
	if (fields.affectedMonitorIds !== undefined) body.affectedMonitorIds = toList(fields.affectedMonitorIds);
	return body;
}

const announcement: Record<string, Handler> = {
	async create(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body = announcementBody({
			...additional,
			title: this.getNodeParameter('title', i) as string,
			body: this.getNodeParameter('body', i) as string,
		});
		return watchForApiRequest.call(this, 'POST', `/status-pages/${enc(pageId)}/announcements`, body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const id = getLocatorValue.call(this, 'announcementId', i);
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		// Version 1 has Update Message at the top level; from version 2 it is one of the Update Fields.
		const body = announcementBody(
			isVersion1.call(this) ? { ...fields, body: this.getNodeParameter('body', i, '') as string } : fields,
		);
		if (Object.keys(body).length === 0) {
			throw new NodeOperationError(this.getNode(), 'Nothing to update', {
				itemIndex: i,
				description: isVersion1.call(this)
					? "Enter an 'Update Message' or add a field under 'Update Fields'."
					: "Add 'Update Message' with 'Status' to post an update, or another field under 'Update Fields'.",
			});
		}
		if ((body.body === undefined) !== (body.status === undefined)) {
			throw new NodeOperationError(this.getNode(), "'Update Message' and 'Status' go together", {
				itemIndex: i,
				description:
					'A message and a status post one update to the announcement timeline. Add the missing one, or leave both out to only edit the title, severity or affected components.',
			});
		}
		return watchForApiRequest.call(
			this,
			'PATCH',
			`/status-pages/${enc(pageId)}/announcements/${enc(id)}`,
			body,
			undefined,
			{ itemIndex: i },
		);
	},

	async delete(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const id = getLocatorValue.call(this, 'announcementId', i);
		const response = await watchForApiRequest.call(
			this,
			'DELETE',
			`/status-pages/${enc(pageId)}/announcements/${enc(id)}`,
			undefined,
			undefined,
			{ itemIndex: i },
		);
		return deleted(id, response);
	},

	async get(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const id = getLocatorValue.call(this, 'announcementId', i);
		const response = (await watchForApiRequest.call(
			this,
			'GET',
			`/status-pages/${enc(pageId)}/announcements/${enc(id)}`,
			undefined,
			undefined,
			{ itemIndex: i },
		)) as IDataObject;
		return simplifyIf.call(this, i, [response], simplifyAnnouncement)[0];
	},

	async getAll(i) {
		const pageId = getLocatorValue.call(this, 'statusPageId', i);
		const rows = await listOrLimit.call(this, i, `/status-pages/${enc(pageId)}/announcements`);
		return simplifyIf.call(this, i, rows, simplifyAnnouncement);
	},
};

// --------------------------------------------------------------------
// Alert rule
// --------------------------------------------------------------------

function ruleBody(fields: IDataObject): IDataObject {
	const body: IDataObject = compact({
		name: fields.name,
		metric: fields.metric,
		operator: fields.operator,
		value: fields.value === undefined || fields.value === '' ? undefined : String(fields.value),
		severity: fields.severity,
		failureThreshold: fields.failureThreshold,
		minFailedProbes: fields.minFailedProbes,
		durationWindow: fields.durationWindow,
		contactGroupId: fields.contactGroupId,
	});
	if (typeof fields.enabled === 'boolean') body.enabled = fields.enabled;
	const regions = toList(fields.regions);
	if (regions.length) body.regions = regions;
	return body;
}

const alertRule: Record<string, Handler> = {
	async create(i) {
		const monitorId = getLocatorValue.call(this, 'monitorId', i);
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body = ruleBody({
			...additional,
			name: this.getNodeParameter('name', i) as string,
			metric: this.getNodeParameter('metric', i) as string,
			operator: this.getNodeParameter('operator', i) as string,
			value: this.getNodeParameter('value', i) as string,
		});
		return watchForApiRequest.call(this, 'POST', `/monitors/${enc(monitorId)}/alert-rules`, body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const monitorId = getLocatorValue.call(this, 'monitorId', i);
		const id = getLocatorValue.call(this, 'alertRuleId', i);
		const body = ruleBody(this.getNodeParameter('updateFields', i, {}) as IDataObject);
		return watchForApiRequest.call(this, 'PATCH', `/monitors/${enc(monitorId)}/alert-rules/${enc(id)}`, body, undefined, {
			itemIndex: i,
		});
	},

	async delete(i) {
		const monitorId = getLocatorValue.call(this, 'monitorId', i);
		const id = getLocatorValue.call(this, 'alertRuleId', i);
		const response = await watchForApiRequest.call(
			this,
			'DELETE',
			`/monitors/${enc(monitorId)}/alert-rules/${enc(id)}`,
			undefined,
			undefined,
			{ itemIndex: i },
		);
		return deleted(id, response);
	},

	async get(i) {
		const monitorId = getLocatorValue.call(this, 'monitorId', i);
		const id = getLocatorValue.call(this, 'alertRuleId', i);
		return watchForApiRequest.call(this, 'GET', `/monitors/${enc(monitorId)}/alert-rules/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
	},

	async getAll(i) {
		const monitorId = getLocatorValue.call(this, 'monitorId', i);
		return listOnce.call(this, i, `/monitors/${enc(monitorId)}/alert-rules`, {}, false);
	},
};

// --------------------------------------------------------------------
// Contacts and contact groups
// --------------------------------------------------------------------

const contact: Record<string, Handler> = {
	async create(i) {
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body: IDataObject = compact({
			name: this.getNodeParameter('name', i) as string,
			email: this.getNodeParameter('email', i) as string,
			phone: additional.phone,
		});
		const groups = toList(additional.groupIds);
		if (groups.length) body.groupIds = groups;
		return watchForApiRequest.call(this, 'POST', '/contacts', body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const id = getLocatorValue.call(this, 'contactId', i);
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const body: IDataObject = compact({ name: fields.name, email: fields.email, phone: fields.phone });
		if (fields.groupIds !== undefined) body.groupIds = toList(fields.groupIds);
		return watchForApiRequest.call(this, 'PATCH', `/contacts/${enc(id)}`, body, undefined, { itemIndex: i });
	},

	async delete(i) {
		const id = getLocatorValue.call(this, 'contactId', i);
		const response = await watchForApiRequest.call(this, 'DELETE', `/contacts/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(id, response);
	},

	async get(i) {
		const id = getLocatorValue.call(this, 'contactId', i);
		return watchForApiRequest.call(this, 'GET', `/contacts/${enc(id)}`, undefined, undefined, { itemIndex: i });
	},

	async getAll(i) {
		return listOrLimit.call(this, i, '/contacts');
	},
};

const contactGroup: Record<string, Handler> = {
	async create(i) {
		const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		const body: IDataObject = compact({
			name: this.getNodeParameter('name', i) as string,
			description: additional.description,
		});
		const members = toList(additional.contactIds);
		if (members.length) body.contactIds = members;
		return watchForApiRequest.call(this, 'POST', '/contact-groups', body, undefined, {
			itemIndex: i,
			idempotencyKey: idempotencyKey.call(this, i, additional),
		});
	},

	async update(i) {
		const id = getLocatorValue.call(this, 'contactGroupId', i);
		const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
		const body: IDataObject = compact({ name: fields.name, description: fields.description });
		if (fields.contactIds !== undefined) body.contactIds = toList(fields.contactIds);
		return watchForApiRequest.call(this, 'PATCH', `/contact-groups/${enc(id)}`, body, undefined, { itemIndex: i });
	},

	async delete(i) {
		const id = getLocatorValue.call(this, 'contactGroupId', i);
		const response = await watchForApiRequest.call(this, 'DELETE', `/contact-groups/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(id, response);
	},

	async get(i) {
		const id = getLocatorValue.call(this, 'contactGroupId', i);
		return watchForApiRequest.call(this, 'GET', `/contact-groups/${enc(id)}`, undefined, undefined, { itemIndex: i });
	},

	async getAll(i) {
		return listOrLimit.call(this, i, '/contact-groups');
	},
};

// --------------------------------------------------------------------
// Host
// --------------------------------------------------------------------

const host: Record<string, Handler> = {
	async create(i) {
		const additional = optionalParameters.call(this, i, 'additionalFields', { description: '', idempotencyKey: '' });
		const description = String(additional.description ?? '').trim();
		return watchForApiRequest.call(
			this,
			'POST',
			'/hosts',
			compact({ name: this.getNodeParameter('name', i) as string, description: description || undefined }),
			undefined,
			{ itemIndex: i, idempotencyKey: idempotencyKey.call(this, i, additional) },
		);
	},

	async delete(i) {
		const id = getLocatorValue.call(this, 'hostId', i);
		const response = await watchForApiRequest.call(this, 'DELETE', `/hosts/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(id, response);
	},

	async get(i) {
		const id = getLocatorValue.call(this, 'hostId', i);
		const response = (await watchForApiRequest.call(this, 'GET', `/hosts/${enc(id)}`, undefined, undefined, {
			itemIndex: i,
		})) as IDataObject;
		return simplifyIf.call(this, i, [response], simplifyHost)[0];
	},

	async getAll(i) {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const rows = await listOrLimit.call(this, i, '/hosts', compact(filters));
		return simplifyIf.call(this, i, rows, simplifyHost);
	},

	async getMetrics(i) {
		const id = getLocatorValue.call(this, 'hostId', i);
		const metrics = toList(this.getNodeParameter('metrics', i)).join(',');
		const options = optionalParameters.call(this, i, 'options', { range: '24h' });
		return watchForApiRequest.call(
			this,
			'GET',
			`/hosts/${enc(id)}/metrics`,
			undefined,
			compact({ metrics, range: options.range }),
			{ itemIndex: i },
		);
	},

	async rotateToken(i) {
		const id = getLocatorValue.call(this, 'hostId', i);
		return watchForApiRequest.call(this, 'POST', `/hosts/${enc(id)}/rotate-token`, undefined, undefined, {
			itemIndex: i,
			idempotencyKey: keyOnly.call(this, i),
		});
	},
};

// --------------------------------------------------------------------
// Account, activity, locations, notifications, on-call, reports,
// third-party services, variables
// --------------------------------------------------------------------

const account: Record<string, Handler> = {
	async get(i) {
		return watchForApiRequest.call(this, 'GET', '/me', undefined, undefined, { itemIndex: i });
	},
	async getPlan(i) {
		return watchForApiRequest.call(this, 'GET', '/plan', undefined, undefined, { itemIndex: i });
	},
	async getSummary(i) {
		return watchForApiRequest.call(this, 'GET', '/summary', undefined, undefined, { itemIndex: i });
	},
};

const activity: Record<string, Handler> = {
	async getAll(i) {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		return listOrLimit.call(
			this,
			i,
			'/activity',
			compact({ ...filters, since: toIsoDate(filters.since), until: toIsoDate(filters.until) }),
		);
	},
};

const location: Record<string, Handler> = {
	async getAll(i) {
		return listOnce.call(this, i, '/locations', {}, false);
	},
};

const notification: Record<string, Handler> = {
	async getAll(i) {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const qs = compact({
			...filters,
			incident_id: filters.incident_id ? filters.incident_id : undefined,
			since: toIsoDate(filters.since),
			until: toIsoDate(filters.until),
		});
		return listOrLimit.call(this, i, '/notifications', qs);
	},
};

const onCallSchedule: Record<string, Handler> = {
	async getAll(i) {
		return listOnce.call(this, i, '/on-call', {}, false);
	},
};

const report: Record<string, Handler> = {
	async get(i) {
		const period = this.getNodeParameter('period', i) as string;
		const options = this.getNodeParameter('reportOptions', i, {}) as IDataObject;
		const qs: IDataObject = {};
		if (period === 'custom') {
			qs.from = toIsoDate(this.getNodeParameter('from', i));
			qs.to = toIsoDate(this.getNodeParameter('to', i));
		} else {
			qs.period = period;
		}
		for (const key of ['insights', 'monitors_table', 'response_time']) {
			if (options[key] === false) qs[key] = 'false';
		}
		const monitorIds = toList(options.monitor_ids);
		const tags = toList(options.tags);
		if (monitorIds.length) qs.monitor_ids = monitorIds.join(',');
		if (tags.length) qs.tags = tags.join(',');
		return watchForApiRequest.call(this, 'GET', '/reports', undefined, qs, { itemIndex: i });
	},

	async getSchedules(i) {
		return listOnce.call(this, i, '/reports/schedules', {}, false);
	},

	async updateSchedule(i) {
		const frequency = this.getNodeParameter('frequency', i) as string;
		const fields = this.getNodeParameter('scheduleFields', i, {}) as IDataObject;
		const body: IDataObject = {};
		if (typeof fields.enabled === 'boolean') body.enabled = fields.enabled;
		if (fields.recipients !== undefined) body.recipients = toList(fields.recipients);
		return watchForApiRequest.call(this, 'PATCH', `/reports/schedules/${enc(frequency)}`, body, undefined, {
			itemIndex: i,
		});
	},
};

const thirdPartyService: Record<string, Handler> = {
	async get(i) {
		const slug = getLocatorValue.call(this, 'serviceSlug', i);
		return watchForApiRequest.call(this, 'GET', `/third-party-services/${enc(slug)}`, undefined, undefined, {
			itemIndex: i,
		});
	},
	async getAll(i) {
		const filters = optionalParameters.call(this, i, 'filters', { q: '' });
		const q = String(filters.q ?? '').trim();
		const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
		const limit = returnAll ? 100 : Math.min(100, this.getNodeParameter('limit', i, 50) as number);
		const response = (await watchForApiRequest.call(this, 'GET', '/third-party-services', undefined, compact({ q, limit }), {
			itemIndex: i,
		})) as { data?: IDataObject[] };
		return response.data ?? [];
	},
};

const variable: Record<string, Handler> = {
	async getAll(i) {
		return listOnce.call(this, i, '/variables', {}, false);
	},
	async set(i) {
		const name = (this.getNodeParameter('name', i) as string).trim();
		return watchForApiRequest.call(
			this,
			'PUT',
			`/variables/${enc(name)}`,
			{
				value: this.getNodeParameter('value', i, '') as string,
				// Always explicit: left out, WatchFor keeps an existing variable's kind and stores a new
				// one as plain text. Version 1 has a Secret toggle, version 2 a Store As choice.
				secret: isVersion1.call(this)
					? (this.getNodeParameter('secret', i, true) as boolean)
					: this.getNodeParameter('storeAs', i, 'secret') !== 'plain',
			},
			undefined,
			{ itemIndex: i },
		);
	},
	async delete(i) {
		const name = (this.getNodeParameter('name', i) as string).trim();
		const response = await watchForApiRequest.call(this, 'DELETE', `/variables/${enc(name)}`, undefined, undefined, {
			itemIndex: i,
		});
		return deleted(name, response);
	},
};

export const handlers: Record<string, Record<string, Handler>> = {
	account,
	activity,
	alertRule,
	announcement,
	contact,
	contactGroup,
	diagnostic,
	host,
	incident,
	location,
	maintenanceWindow,
	monitor,
	notification,
	onCallSchedule,
	report,
	statusPage,
	statusPageComponent,
	thirdPartyService,
	variable,
};
