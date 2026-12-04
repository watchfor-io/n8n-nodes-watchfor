import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';
import { simplifyIncident, simplifyMonitor, toList } from '../WatchFor/helpers';
import { watchForApiRequest, watchForApiRequestAllItems } from '../WatchFor/transport';
import {
	diffStatuses,
	disappeared,
	expiryFromMonitor,
	expiryKey,
	maxIncidentId,
	newlyAcknowledged,
	pickNewIncidents,
	planLookups,
	pruneEmitted,
	type ResumePoint,
	takeUnemitted,
	toOpenMap,
	toStatusMap,
	type TriggerState,
} from './state';

type Row = IDataObject;

/** Incident pages read per poll (100 each); older pages carry over to the next poll. */
const MAX_INCIDENT_PAGES = 10;
/** Incident lookups per poll for incidents that left the open list; the rest carry over. */
const MAX_LOOKUPS_PER_POLL = 50;
/** Pages of open incidents per status. */
const MAX_OPEN_PAGES = 20;
/** Monitors compared per poll for status changes (the largest plan has 250). */
const MAX_MONITORS = 1000;
/** SSL and Domain monitors read per type when the summary does not list them all. */
const MAX_EXPIRY_LOOKUPS = 200;

export class WatchForTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WatchFor Trigger',
		name: 'watchForTrigger',
		icon: { light: 'file:watchfor.svg', dark: 'file:watchfor.dark.svg' },
		group: ['trigger'],
		version: [1],
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts the workflow when a WatchFor incident opens, is acknowledged or resolved, a monitor changes status, or a certificate or domain is close to expiry',
		defaults: {
			name: 'WatchFor Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'watchForApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				default: 'incident.opened',
				options: [
					{
						name: 'Certificate or Domain Expiring',
						value: 'certificate.expiring',
						description: 'A monitored TLS certificate or domain registration expires within the days you set',
					},
					{
						name: 'Incident Acknowledged',
						value: 'incident.acknowledged',
						description: 'Someone acknowledged an open incident',
					},
					{
						name: 'Incident Opened',
						value: 'incident.opened',
						description: 'A new incident was opened (confirmed by WatchFor\'s alert rules)',
					},
					{
						name: 'Incident Resolved',
						value: 'incident.resolved',
						description: 'An incident was resolved, automatically or by a person',
					},
					{
						name: 'Monitor Status Changed',
						value: 'monitor.status_changed',
						description: 'A monitor moved between up, degraded, down, paused and unknown',
					},
				],
			},
			{
				displayName:
					'This trigger checks the WatchFor API on the schedule above and never emits the same event twice. For delivery within seconds, add a Webhook alert channel in WatchFor that points to an n8n Webhook node; the node docs show how.',
				name: 'pollingNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Days Before Expiry',
				name: 'expiryDays',
				type: 'number',
				default: 14,
				typeOptions: { minValue: 0, maxValue: 365 },
				description:
					'Fire when fewer days than this are left. Each certificate or domain fires once per expiry date; a renewal resets it. Covers the ten soonest expiries in the organization.',
				displayOptions: { show: { event: ['certificate.expiring'] } },
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				options: [
					{
						displayName: 'Kinds',
						name: 'kinds',
						type: 'multiOptions',
						default: ['certificate', 'domain'],
						options: [
							{ name: 'Certificate', value: 'certificate' },
							{ name: 'Domain', value: 'domain' },
						],
						displayOptions: { show: { '/event': ['certificate.expiring'] } },
					},
					{
						displayName: 'Monitor Names or IDs',
						name: 'monitorIds',
						type: 'multiOptions',
						default: [],
						typeOptions: { loadOptionsMethod: 'getMonitors' },
						description:
							'Only events of these monitors. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'Monitor Tags',
						name: 'tags',
						type: 'string',
						default: '',
						placeholder: 'e.g. prod, api',
						description: 'Comma-separated. Only events of monitors that carry at least one of these tags.',
						displayOptions: { hide: { '/event': ['certificate.expiring'] } },
					},
					{
						displayName: 'Severities',
						name: 'severities',
						type: 'multiOptions',
						default: [],
						options: [
							{ name: 'Critical', value: 'critical' },
							{ name: 'Warning', value: 'warning' },
						],
						description: 'Only incidents with these severities. Leave empty for all.',
						displayOptions: {
							show: { '/event': ['incident.opened', 'incident.acknowledged', 'incident.resolved'] },
						},
					},
					{
						displayName: 'To Statuses',
						name: 'toStatuses',
						type: 'multiOptions',
						default: [],
						options: [
							{ name: 'Degraded', value: 'degraded' },
							{ name: 'Down', value: 'down' },
							{ name: 'Paused', value: 'paused' },
							{ name: 'Unknown', value: 'unknown' },
							{ name: 'Up', value: 'up' },
						],
						description: 'Only changes into these statuses. Leave empty for all.',
						displayOptions: { show: { '/event': ['monitor.status_changed'] } },
					},
				],
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description: 'Whether to return a simplified version of the response instead of the raw data',
				displayOptions: { hide: { event: ['certificate.expiring'] } },
			},
		],
	};

	methods = {
		loadOptions: {
			async getMonitors(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const monitors = await watchForApiRequestAllItems.call(this, '/monitors', {}, 1000);
				return monitors
					.map((monitor) => ({
						name: String(monitor.name),
						value: String(monitor.id),
						description: `${String(monitor.type)} · ${String(monitor.target ?? '')}`,
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as string;
		const filters = this.getNodeParameter('filters', {}) as IDataObject;
		const simplify = this.getNodeParameter('simplify', true) as boolean;
		const expiryDays = this.getNodeParameter('expiryDays', 14) as number;
		const manual = this.getMode() === 'manual';
		const now = Date.now();
		const detectedAt = new Date(now).toISOString();

		const staticData = this.getWorkflowStaticData('node') as TriggerState;
		const key = JSON.stringify({ event, filters, expiryDays });
		if (!manual && staticData.key !== key) {
			// New event or filters: start over so old events are not replayed.
			for (const field of Object.keys(staticData)) delete (staticData as IDataObject)[field];
			staticData.key = key;
		}

		const monitorIds = new Set(toList(filters.monitorIds));
		const tags = toList(filters.tags);
		const severities = new Set(toList(filters.severities));
		const tagMonitorIds = await monitorsWithTags.call(this, tags);

		const monitorAllowed = (monitorId: unknown): boolean => {
			const id = String(monitorId ?? '');
			if (monitorIds.size && !monitorIds.has(id)) return false;
			if (tagMonitorIds && !tagMonitorIds.has(id)) return false;
			return true;
		};
		const incidentAllowed = (row: Row): boolean => {
			if (severities.size && !severities.has(String(row.severity))) return false;
			return monitorAllowed((row.monitor as Row | null | undefined)?.id);
		};
		const incidentOut = (row: Row, name: string): IDataObject => ({
			event: name,
			detected_at: detectedAt,
			...(simplify ? simplifyIncident(row) : row),
		});
		// Server-side filters only when they are exact; the rest is filtered here.
		const incidentQuery = (): IDataObject => {
			const qs: IDataObject = {};
			if (severities.size === 1) qs.severity = [...severities][0];
			if (monitorIds.size === 1 && !tagMonitorIds) qs.monitor_id = [...monitorIds][0];
			return qs;
		};

		let output: IDataObject[] = [];

		if (event === 'incident.opened') {
			if (manual) {
				const latest = await watchForApiRequestAllItems.call(this, '/incidents', incidentQuery(), 50, { maxPages: 1 });
				const sample = latest.find(incidentAllowed);
				output = sample ? [incidentOut(sample, event)] : [];
			} else if (staticData.lastId === undefined) {
				staticData.lastId = await highestIncidentId.call(this);
				staticData.emitted = {};
				return null;
			} else {
				const emitted = pruneEmitted(staticData.emitted, now);
				const fresh = await scanNewIncidents.call(this, staticData, incidentQuery());
				output = takeUnemitted(fresh.filter(incidentAllowed), (row) => `opn:${String(row.id)}`, emitted, now).map(
					(row) => incidentOut(row, event),
				);
				staticData.emitted = emitted;
			}
		} else if (event === 'incident.acknowledged' || event === 'incident.resolved') {
			const wantAck = event === 'incident.acknowledged';
			if (manual) {
				const qs: IDataObject = { ...incidentQuery(), status: wantAck ? 'acknowledged' : 'resolved' };
				let rows = await watchForApiRequestAllItems.call(this, '/incidents', qs, 50, { maxPages: 1 });
				if (wantAck && rows.length === 0) {
					const resolved = await watchForApiRequestAllItems.call(
						this,
						'/incidents',
						{ ...incidentQuery(), status: 'resolved' },
						50,
						{ maxPages: 1 },
					);
					rows = resolved.filter((row) => row.acknowledged_at);
				}
				const sample = rows.find(incidentAllowed);
				output = sample ? [incidentOut(sample, event)] : [];
			} else {
				const open = await openIncidents.call(this);
				if (staticData.open === undefined || staticData.lastId === undefined) {
					staticData.open = toOpenMap(open);
					staticData.lastId = Math.max(await highestIncidentId.call(this), maxIncidentId(open, 0));
					staticData.pending = [];
					staticData.emitted = {};
					return null;
				}

				const previous = staticData.open;
				const emitted = pruneEmitted(staticData.emitted, now);
				const candidates: Row[] = [];

				if (wantAck) candidates.push(...newlyAcknowledged(previous, open));

				// Incidents that opened after the last poll and are already closed never showed up as
				// open. They are found by id, not by time.
				for (const row of await scanNewIncidents.call(this, staticData, {})) {
					if (row.status !== 'resolved' || previous[String(row.id)]) continue;
					if (!wantAck || row.acknowledged_at) candidates.push(row);
				}

				// Incidents that left the open list. A burst larger than the lookup budget carries over.
				const lookups = planLookups(staticData.pending, disappeared(previous, open), MAX_LOOKUPS_PER_POLL);
				for (const entry of lookups.now) {
					let row: Row;
					try {
						row = await watchForApiRequest.call(this, 'GET', `/incidents/${encodeURIComponent(entry.id)}`);
					} catch (error) {
						// A deleted incident (404) has nothing to report; anything else should surface.
						if ((error as { httpCode?: string }).httpCode === '404') continue;
						throw new NodeApiError(this.getNode(), error as JsonObject);
					}
					if (wantAck) {
						if (entry.status === 'firing' && row.acknowledged_at) candidates.push(row);
					} else if (row.status === 'resolved') {
						candidates.push(row);
					}
				}

				const prefix = wantAck ? 'ack' : 'res';
				output = takeUnemitted(candidates.filter(incidentAllowed), (row) => `${prefix}:${String(row.id)}`, emitted, now)
					.sort((a, b) => Number(a.id) - Number(b.id))
					.map((row) => incidentOut(row, event));

				staticData.open = toOpenMap(open);
				staticData.lastId = Math.max(staticData.lastId ?? 0, maxIncidentId(open, 0));
				staticData.pending = lookups.later;
				staticData.emitted = emitted;
			}
		} else if (event === 'monitor.status_changed') {
			const toStatuses = new Set(toList(filters.toStatuses));
			const page = await readMonitors.call(this);
			const monitors = page.rows;
			const monitorOut = (monitor: Row, previousStatus: string | null): IDataObject => ({
				event,
				detected_at: detectedAt,
				previous_status: previousStatus,
				...(simplify ? simplifyMonitor(monitor) : monitor),
			});
			if (manual) {
				const sample = monitors
					.filter((monitor) => monitorAllowed(monitor.id))
					.filter((monitor) => !toStatuses.size || toStatuses.has(String(monitor.status)))
					.sort((a, b) => String(b.status_since ?? '').localeCompare(String(a.status_since ?? '')))[0];
				output = sample ? [monitorOut(sample, null)] : [];
			} else if (staticData.statuses === undefined) {
				staticData.statuses = toStatusMap(monitors);
				return null;
			} else {
				output = diffStatuses(staticData.statuses, monitors)
					.filter((change) => monitorAllowed(change.monitor.id))
					.filter((change) => !toStatuses.size || toStatuses.has(String(change.monitor.status)))
					.map((change) => monitorOut(change.monitor, change.previousStatus));
				// When the page budget cut the list, keep what we knew about the monitors not read.
				staticData.statuses = page.complete
					? toStatusMap(monitors)
					: { ...staticData.statuses, ...toStatusMap(monitors) };
			}
		} else if (event === 'certificate.expiring') {
			const kinds = new Set(toList(filters.kinds ?? ['certificate', 'domain']));
			const items = (await expiringItems.call(this, kinds)).filter((item) => monitorAllowed(item.monitor_id));
			const due = items.filter((item) => Number(item.days_left) < expiryDays);
			const toOut = (item: Row): IDataObject => ({
				event: item.kind === 'domain' ? 'domain.expiring' : 'certificate.expiring',
				detected_at: detectedAt,
				...item,
			});
			if (manual) {
				const sample = due[0] ?? items[0];
				output = sample ? [toOut(sample)] : [];
			} else {
				const emitted = pruneEmitted(staticData.emitted, now);
				output = takeUnemitted(due, expiryKey, emitted, now).map(toOut);
				staticData.emitted = emitted;
			}
		}

		if (output.length === 0) return null;
		return [this.helpers.returnJsonArray(output)];
	}
}

/** Highest incident id in the organization (0 when there are none). */
async function highestIncidentId(this: IPollFunctions): Promise<number> {
	const latest = await watchForApiRequestAllItems.call(this, '/incidents', {}, 1, { maxPages: 1 });
	return maxIncidentId(latest, 0);
}

/** Every open incident: firing and acknowledged. */
async function openIncidents(this: IPollFunctions): Promise<Row[]> {
	const firing = await watchForApiRequestAllItems.call(this, '/incidents', { status: 'firing' }, undefined, {
		maxPages: MAX_OPEN_PAGES,
	});
	const acknowledged = await watchForApiRequestAllItems.call(this, '/incidents', { status: 'acknowledged' }, undefined, {
		maxPages: MAX_OPEN_PAGES,
	});
	return [...firing, ...acknowledged];
}

interface DownwardPage {
	rows: Row[];
	/** Set when the page budget ran out before reaching the floor. */
	cursor?: string;
}

/** Reads incidents newest first, from `cursor` (or the top) down to ids above `floor`. */
async function readIncidentsDown(
	this: IPollFunctions,
	qs: IDataObject,
	cursor: string | undefined,
	floor: number,
): Promise<DownwardPage> {
	const rows: Row[] = [];
	let next = cursor;
	for (let page = 0; page < MAX_INCIDENT_PAGES; page++) {
		const response = (await watchForApiRequest.call(this, 'GET', '/incidents', undefined, {
			...qs,
			limit: 100,
			cursor: next,
		})) as { data?: Row[]; has_more?: boolean; next_cursor?: string | null };
		const data = Array.isArray(response.data) ? response.data : [];
		for (const row of data) {
			if (Number(row.id) <= floor) return { rows };
			rows.push(row);
		}
		if (!response.has_more || !response.next_cursor) return { rows };
		next = response.next_cursor;
	}
	return { rows, cursor: next };
}

/**
 * Incidents with ids above the last one seen, oldest first. When a burst is larger than the page
 * budget, the older pages are remembered as resume points and read on the next polls, so no
 * incident is skipped.
 */
async function scanNewIncidents(this: IPollFunctions, state: TriggerState, qs: IDataObject): Promise<Row[]> {
	const floor = state.lastId ?? 0;
	const rows: Row[] = [];
	const resume: ResumePoint[] = [];
	for (const point of state.resume ?? []) {
		const page = await readIncidentsDown.call(this, qs, point.cursor, point.floor);
		rows.push(...page.rows);
		if (page.cursor) resume.push({ cursor: page.cursor, floor: point.floor });
	}
	const top = await readIncidentsDown.call(this, qs, undefined, floor);
	rows.push(...top.rows);
	if (top.cursor) resume.push({ cursor: top.cursor, floor });
	state.resume = resume;
	state.lastId = maxIncidentId(top.rows, floor);
	return pickNewIncidents(rows, Number.NEGATIVE_INFINITY);
}

/** Monitors, bounded so one poll stays well inside the per-minute request budget. */
async function readMonitors(this: IPollFunctions): Promise<{ rows: Row[]; complete: boolean }> {
	const rows = await watchForApiRequestAllItems.call(this, '/monitors', {}, MAX_MONITORS + 1, {
		maxPages: Math.ceil((MAX_MONITORS + 1) / 100),
	});
	return { rows: rows.slice(0, MAX_MONITORS), complete: rows.length <= MAX_MONITORS };
}

/**
 * Every monitored certificate and domain with its expiry. The summary lists the ten soonest; when
 * the organization has more, each SSL and Domain monitor is read, so expired ones cannot hide the
 * rest.
 */
async function expiringItems(this: IPollFunctions, kinds: Set<string>): Promise<Row[]> {
	const summary = (await watchForApiRequest.call(this, 'GET', '/summary')) as Row;
	const expiring = (summary.expiring ?? {}) as Row;
	const soonest = (Array.isArray(expiring.soonest) ? expiring.soonest : []) as Row[];
	const monitored =
		Number(((expiring.certificates ?? {}) as Row).monitored ?? 0) + Number(((expiring.domains ?? {}) as Row).monitored ?? 0);
	if (monitored <= soonest.length) {
		return soonest.filter((item) => kinds.size === 0 || kinds.has(String(item.kind)));
	}
	const types = [kinds.has('certificate') || kinds.size === 0 ? 'ssl' : '', kinds.has('domain') || kinds.size === 0 ? 'rdap' : ''].filter(Boolean);
	const items: Row[] = [];
	for (const type of types) {
		const monitors = await watchForApiRequestAllItems.call(this, '/monitors', { type }, MAX_EXPIRY_LOOKUPS, { maxPages: 5 });
		for (const monitor of monitors) {
			const detail = (await watchForApiRequest.call(this, 'GET', `/monitors/${encodeURIComponent(String(monitor.id))}`)) as Row;
			const item = expiryFromMonitor(detail);
			if (item) items.push(item);
		}
	}
	return items.sort((a, b) => Number(a.days_left) - Number(b.days_left));
}

/** Monitor IDs that carry at least one of the tags, or undefined when no tag filter is set. */
async function monitorsWithTags(this: IPollFunctions, tags: string[]): Promise<Set<string> | undefined> {
	if (tags.length === 0) return undefined;
	const ids = new Set<string>();
	for (const tag of tags) {
		const rows = await watchForApiRequestAllItems.call(this, '/monitors', { tag }, undefined, { maxPages: 20 });
		for (const row of rows) ids.add(String(row.id));
	}
	return ids;
}
