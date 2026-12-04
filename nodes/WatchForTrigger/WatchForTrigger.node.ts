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
	disappeared,
	diffStatuses,
	expiryKey,
	maxIncidentId,
	newlyAcknowledged,
	OVERLAP_MS,
	pickNewIncidents,
	pruneEmitted,
	takeUnemitted,
	toOpenMap,
	toStatusMap,
	type TriggerState,
} from './state';

type Row = IDataObject;

const MAX_INCIDENT_PAGES = 10;
const MAX_LOOKUPS_PER_POLL = 50;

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
		const incidentQuery = (): IDataObject => {
			const qs: IDataObject = {};
			if (severities.size === 1) qs.severity = [...severities][0];
			if (monitorIds.size === 1 && !tagMonitorIds) qs.monitor_id = [...monitorIds][0];
			return qs;
		};

		let output: IDataObject[] = [];

		if (event === 'incident.opened') {
			if (manual) {
				const latest = await watchForApiRequestAllItems.call(this, '/incidents', incidentQuery(), 50, {
					maxPages: 1,
				});
				const sample = latest.find(incidentAllowed);
				output = sample ? [incidentOut(sample, event)] : [];
			} else if (staticData.lastId === undefined) {
				const latest = await watchForApiRequestAllItems.call(this, '/incidents', {}, 1, { maxPages: 1 });
				staticData.lastId = maxIncidentId(latest, 0);
				return null;
			} else {
				const lastId = staticData.lastId;
				const rows = await watchForApiRequestAllItems.call(this, '/incidents', incidentQuery(), undefined, {
					maxPages: MAX_INCIDENT_PAGES,
					stopWhen: (row) => Number(row.id) <= lastId,
				});
				staticData.lastId = maxIncidentId(rows, lastId);
				output = pickNewIncidents(rows, lastId)
					.filter(incidentAllowed)
					.map((row) => incidentOut(row, event));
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
				const open = [
					...(await watchForApiRequestAllItems.call(this, '/incidents', { status: 'firing' }, undefined, {
						maxPages: 20,
					})),
					...(await watchForApiRequestAllItems.call(this, '/incidents', { status: 'acknowledged' }, undefined, {
						maxPages: 20,
					})),
				];
				if (staticData.open === undefined || staticData.lastPollAt === undefined) {
					// Incidents that closed just before activation fall inside the next poll's
					// look-back window; mark them as seen so they are not reported as new.
					const recentlyClosed = await watchForApiRequestAllItems.call(
						this,
						'/incidents',
						{ status: 'resolved', since: new Date(now - OVERLAP_MS).toISOString() },
						undefined,
						{ maxPages: 5 },
					);
					const emitted: Record<string, number> = {};
					for (const row of recentlyClosed) {
						emitted[`res:${String(row.id)}`] = now;
						if (row.acknowledged_at) emitted[`ack:${String(row.id)}`] = now;
					}
					staticData.open = toOpenMap(open);
					staticData.lastPollAt = now;
					staticData.emitted = emitted;
					return null;
				}

				const previous = staticData.open;
				const emitted = pruneEmitted(staticData.emitted, now);
				const candidates: Row[] = [];

				if (wantAck) candidates.push(...newlyAcknowledged(previous, open));

				// Incidents that left the open set since the last poll.
				const gone = disappeared(previous, open).slice(0, MAX_LOOKUPS_PER_POLL);
				for (const id of gone) {
					let row: Row | undefined;
					try {
						row = (await watchForApiRequest.call(this, 'GET', `/incidents/${encodeURIComponent(id)}`)) as Row;
					} catch (error) {
						// A deleted incident (404) has nothing to report; anything else should surface.
						if ((error as { httpCode?: string }).httpCode === '404') continue;
						throw new NodeApiError(this.getNode(), error as JsonObject);
					}
					if (wantAck) {
						if (previous[id]?.status === 'firing' && row.acknowledged_at) candidates.push(row);
					} else if (row.status === 'resolved') {
						candidates.push(row);
					}
				}

				// Incidents that opened and closed between two polls never showed up as open.
				const since = new Date(staticData.lastPollAt - OVERLAP_MS).toISOString();
				const recent = await watchForApiRequestAllItems.call(
					this,
					'/incidents',
					{ status: 'resolved', since },
					undefined,
					{ maxPages: 5 },
				);
				for (const row of recent) {
					if (previous[String(row.id)]) continue;
					if (wantAck ? Boolean(row.acknowledged_at) : true) candidates.push(row);
				}

				const prefix = wantAck ? 'ack' : 'res';
				const fresh = takeUnemitted(
					candidates.filter(incidentAllowed),
					(row) => `${prefix}:${String(row.id)}`,
					emitted,
					now,
				);
				output = fresh
					.sort((a, b) => Number(a.id) - Number(b.id))
					.map((row) => incidentOut(row, event));

				staticData.open = toOpenMap(open);
				staticData.lastPollAt = now;
				staticData.emitted = emitted;
			}
		} else if (event === 'monitor.status_changed') {
			const toStatuses = new Set(toList(filters.toStatuses));
			const monitors = await watchForApiRequestAllItems.call(this, '/monitors', {}, undefined, { maxPages: 100 });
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
				staticData.statuses = toStatusMap(monitors);
			}
		} else if (event === 'certificate.expiring') {
			const kinds = new Set(toList(filters.kinds ?? ['certificate', 'domain']));
			const summary = (await watchForApiRequest.call(this, 'GET', '/summary')) as Row;
			const expiring = ((summary.expiring as Row | undefined)?.soonest as Row[] | undefined) ?? [];
			const due = expiring
				.filter((item) => kinds.size === 0 || kinds.has(String(item.kind)))
				.filter((item) => monitorAllowed(item.monitor_id))
				.filter((item) => Number(item.days_left) < expiryDays);
			const toOut = (item: Row): IDataObject => ({
				event: item.kind === 'domain' ? 'domain.expiring' : 'certificate.expiring',
				detected_at: detectedAt,
				...item,
			});
			if (manual) {
				const sample = due[0] ?? expiring.find((item) => kinds.has(String(item.kind)));
				output = sample ? [toOut(sample)] : [];
			} else {
				const emitted = pruneEmitted(staticData.emitted, now);
				// Keep expiry keys for a year: the key carries the expiry date, so a renewal is a new key.
				for (const [entry, at] of Object.entries(staticData.emitted ?? {})) {
					if (entry.startsWith('exp:')) emitted[entry] = at;
				}
				output = takeUnemitted(due, expiryKey, emitted, now).map(toOut);
				staticData.emitted = emitted;
			}
		}

		if (output.length === 0) return null;
		return [this.helpers.returnJsonArray(output)];
	}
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
