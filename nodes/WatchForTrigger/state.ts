import type { IDataObject } from 'n8n-workflow';

/**
 * Pure helpers for the polling trigger. They take the previous state and fresh API rows
 * and return what to emit plus the next state, so the dedup rules are unit-testable.
 *
 * Incident detection never compares timestamps: WatchFor dates an incident from its first
 * failing check, so `started_at` can be minutes older than the moment the incident appears.
 * New incidents are recognised by id (ids only grow), closed ones by leaving the open list.
 */

export const EMITTED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Expiry keys carry the expiry date, so they can live long; a renewal produces a new key. */
export const EXPIRY_KEY_TTL_MS = 400 * 24 * 60 * 60 * 1000;

export type OpenIncidents = Record<string, { status: string }>;

/** Older incident pages still to read after a poll stopped at its page budget. */
export interface ResumePoint {
	cursor: string;
	/** Read down to (not including) this id. */
	floor: number;
}

/** An incident that left the open list and still needs a lookup, with its status when last seen. */
export interface PendingLookup {
	id: string;
	status: string;
}

export interface TriggerState {
	key?: string;
	/** Highest incident id seen so far. */
	lastId?: number;
	resume?: ResumePoint[];
	open?: OpenIncidents;
	pending?: PendingLookup[];
	statuses?: Record<string, string>;
	emitted?: Record<string, number>;
}

export function incidentId(row: IDataObject): number {
	return Number(row.id);
}

/** Incidents with an id above lastId, oldest first. */
export function pickNewIncidents(rows: IDataObject[], lastId: number): IDataObject[] {
	return rows
		.filter((row) => Number.isFinite(incidentId(row)) && incidentId(row) > lastId)
		.sort((a, b) => incidentId(a) - incidentId(b));
}

export function maxIncidentId(rows: IDataObject[], fallback: number): number {
	return rows.reduce((max, row) => Math.max(max, Number.isFinite(incidentId(row)) ? incidentId(row) : max), fallback);
}

export function toOpenMap(rows: IDataObject[]): OpenIncidents {
	const map: OpenIncidents = {};
	for (const row of rows) map[String(row.id)] = { status: String(row.status) };
	return map;
}

/** Open incidents that are acknowledged now but were not acknowledged (or not known) at the previous poll. */
export function newlyAcknowledged(previous: OpenIncidents, currentRows: IDataObject[]): IDataObject[] {
	return currentRows.filter((row) => {
		if (row.status !== 'acknowledged') return false;
		const before = previous[String(row.id)];
		return !before || before.status !== 'acknowledged';
	});
}

/** Incidents that were open at the previous poll and are not open any more, with their old status. */
export function disappeared(previous: OpenIncidents, currentRows: IDataObject[]): PendingLookup[] {
	const now = new Set(currentRows.map((row) => String(row.id)));
	return Object.entries(previous)
		.filter(([id]) => !now.has(id))
		.map(([id, value]) => ({ id, status: value.status }));
}

/**
 * Lookups to do this poll and the ones carried to the next poll. Nothing is dropped: a burst of
 * closed incidents is worked through over several polls.
 */
export function planLookups(
	carried: PendingLookup[] | undefined,
	fresh: PendingLookup[],
	budget: number,
): { now: PendingLookup[]; later: PendingLookup[] } {
	const queue: PendingLookup[] = [];
	const seen = new Set<string>();
	for (const entry of [...(carried ?? []), ...fresh]) {
		if (seen.has(entry.id)) continue;
		seen.add(entry.id);
		queue.push(entry);
	}
	return { now: queue.slice(0, budget), later: queue.slice(budget) };
}

export interface StatusChange {
	monitor: IDataObject;
	previousStatus: string;
}

/** Monitors whose status differs from the previous poll. Monitors seen for the first time are not changes. */
export function diffStatuses(previous: Record<string, string>, monitors: IDataObject[]): StatusChange[] {
	const changes: StatusChange[] = [];
	for (const monitor of monitors) {
		const id = String(monitor.id);
		const before = previous[id];
		if (before !== undefined && before !== String(monitor.status)) {
			changes.push({ monitor, previousStatus: before });
		}
	}
	return changes;
}

export function toStatusMap(monitors: IDataObject[]): Record<string, string> {
	const map: Record<string, string> = {};
	for (const monitor of monitors) map[String(monitor.id)] = String(monitor.status);
	return map;
}

/** Drops dedup keys past their TTL so static data stays small. */
export function pruneEmitted(emitted: Record<string, number> | undefined, now: number): Record<string, number> {
	const result: Record<string, number> = {};
	for (const [key, at] of Object.entries(emitted ?? {})) {
		const ttl = key.startsWith('exp:') ? EXPIRY_KEY_TTL_MS : EMITTED_TTL_MS;
		if (now - at < ttl) result[key] = at;
	}
	return result;
}

/** Returns the rows whose key was not emitted yet and marks them as emitted. */
export function takeUnemitted(
	rows: IDataObject[],
	keyOf: (row: IDataObject) => string,
	emitted: Record<string, number>,
	now: number,
): IDataObject[] {
	const fresh: IDataObject[] = [];
	for (const row of rows) {
		const key = keyOf(row);
		if (emitted[key] !== undefined) continue;
		emitted[key] = now;
		fresh.push(row);
	}
	return fresh;
}

export function expiryKey(item: IDataObject): string {
	return `exp:${String(item.monitor_id)}:${String(item.kind)}:${String(item.expires_at)}`;
}

/** The expiry fields of a monitor's `latest` block, shaped like `/summary` → `expiring.soonest`. */
export function expiryFromMonitor(monitor: IDataObject): IDataObject | undefined {
	const latest = (monitor.latest ?? {}) as IDataObject;
	const days = latest.days_until_expiry;
	if (typeof days !== 'number') return undefined;
	const kind = latest.kind === 'rdap' ? 'domain' : latest.kind === 'ssl' ? 'certificate' : undefined;
	if (!kind) return undefined;
	return {
		monitor_id: monitor.id,
		name: monitor.name,
		kind,
		target: monitor.target,
		expires_at: latest.not_after ?? latest.expires_at ?? null,
		days_left: days,
	};
}
