import type { IDataObject } from 'n8n-workflow';

/**
 * Pure helpers for the polling trigger. They take the previous state and fresh API rows
 * and return what to emit plus the next state, so the dedup rules are unit-testable.
 */

export const EMITTED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Look-back used when asking for incidents that opened and closed between two polls. */
export const OVERLAP_MS = 2 * 60 * 1000;

export type OpenIncidents = Record<string, { status: string }>;

export interface TriggerState {
	key?: string;
	lastId?: number;
	open?: OpenIncidents;
	lastPollAt?: number;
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

/** IDs that were open at the previous poll and are not open any more. */
export function disappeared(previous: OpenIncidents, currentRows: IDataObject[]): string[] {
	const now = new Set(currentRows.map((row) => String(row.id)));
	return Object.keys(previous).filter((id) => !now.has(id));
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

/** Drops dedup keys older than the TTL so static data stays small. */
export function pruneEmitted(emitted: Record<string, number> | undefined, now: number): Record<string, number> {
	const result: Record<string, number> = {};
	for (const [key, at] of Object.entries(emitted ?? {})) {
		if (now - at < EMITTED_TTL_MS) result[key] = at;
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
