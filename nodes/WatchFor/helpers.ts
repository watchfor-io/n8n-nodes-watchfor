import type { IDataObject, IExecuteFunctions, INode } from 'n8n-workflow';
import { jsonParse, NodeOperationError } from 'n8n-workflow';

/** Splits "a, b,c" or an array into trimmed, non-empty strings. */
export function toList(value: unknown): string[] {
	if (value === undefined || value === null || value === '') return [];
	if (Array.isArray(value)) {
		return value.map((v) => String(v).trim()).filter((v) => v.length > 0);
	}
	return String(value)
		.split(',')
		.map((v) => v.trim())
		.filter((v) => v.length > 0);
}

/** Parses a JSON parameter that may arrive as a string or an already-parsed object. */
export function parseJsonObject(
	node: INode,
	value: unknown,
	fieldName: string,
	itemIndex: number,
): IDataObject {
	if (value === undefined || value === null || value === '') return {};
	if (typeof value === 'object' && !Array.isArray(value)) return value as IDataObject;
	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (trimmed === '' || trimmed === '{}') return {};
		let parsed: unknown;
		try {
			parsed = jsonParse(trimmed);
		} catch {
			throw new NodeOperationError(node, `'${fieldName}' is not valid JSON`, {
				itemIndex,
				description: `Enter a JSON object, for example {"timeoutSeconds": 10}.`,
			});
		}
		if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
			return parsed as IDataObject;
		}
	}
	throw new NodeOperationError(node, `'${fieldName}' must be a JSON object`, {
		itemIndex,
		description: `Enter a JSON object, for example {"timeoutSeconds": 10}.`,
	});
}

/** Drops undefined, null and empty-string values so PATCH bodies only carry what the user set. */
export function compact(object: IDataObject): IDataObject {
	const result: IDataObject = {};
	for (const [key, value] of Object.entries(object)) {
		if (value === undefined || value === null || value === '') continue;
		result[key] = value;
	}
	return result;
}

/** Reads a resource locator parameter and returns its plain value. */
export function getLocatorValue(this: IExecuteFunctions, name: string, itemIndex: number): string {
	const value = this.getNodeParameter(name, itemIndex, '', { extractValue: true }) as
		| string
		| number;
	const text = String(value ?? '').trim();
	if (!text) {
		throw new NodeOperationError(this.getNode(), `'${name}' is empty`, {
			itemIndex,
			description: 'Pick an entry from the list, paste its URL or enter its ID.',
		});
	}
	return text;
}

/** Reads an incident locator; incident IDs are integers. */
export function getIncidentId(this: IExecuteFunctions, itemIndex: number, name = 'incidentId'): string {
	const raw = getLocatorValue.call(this, name, itemIndex);
	const id = raw.replace(/^#/, '');
	if (!/^\d+$/.test(id)) {
		throw new NodeOperationError(this.getNode(), `'Incident' must be a numeric incident ID`, {
			itemIndex,
			description: `Got "${raw}". Incident IDs are numbers, for example 4743.`,
		});
	}
	return id;
}

export function toIsoDate(value: unknown): string | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	const text = String(value);
	const parsed = Date.parse(text);
	if (Number.isNaN(parsed)) return text;
	return new Date(parsed).toISOString();
}

function pick(source: IDataObject, keys: string[]): IDataObject {
	const result: IDataObject = {};
	for (const key of keys) {
		if (key in source) result[key] = source[key];
	}
	return result;
}

export function simplifyMonitor(monitor: IDataObject): IDataObject {
	const current = monitor.current_incident as IDataObject | null | undefined;
	return {
		...pick(monitor, [
			'id',
			'name',
			'type',
			'target',
			'status',
			'status_reason',
			'status_since',
			'interval_seconds',
			'tags',
		]),
		current_incident_id: current?.id ?? null,
	};
}

export function simplifyIncident(incident: IDataObject): IDataObject {
	const monitor = (incident.monitor ?? {}) as IDataObject;
	const rule = (incident.rule ?? {}) as IDataObject;
	return {
		...pick(incident, ['id', 'status', 'severity', 'message']),
		monitor_id: monitor.id ?? null,
		monitor_name: monitor.name ?? null,
		rule_name: rule.name ?? null,
		...pick(incident, ['started_at', 'acknowledged_at', 'resolved_at', 'duration_seconds']),
	};
}

export function simplifyHost(host: IDataObject): IDataObject {
	const metrics = (host.metrics ?? {}) as IDataObject;
	return {
		...pick(host, ['id', 'name', 'status', 'last_seen_at', 'os', 'agent_version', 'tags']),
		cpu_pct: metrics.cpu_pct ?? null,
		memory_pct: metrics.memory_pct ?? null,
		disk_pct: metrics.disk_pct ?? null,
	};
}

export function simplifyCheck(check: IDataObject): IDataObject {
	return pick(check, [
		'run_id',
		'timestamp',
		'success',
		'duration_ms',
		'location_name',
		'location_country_code',
		'status_code',
		'error',
		'target',
		'event',
	]);
}

export function simplifyMaintenanceWindow(window: IDataObject): IDataObject {
	return pick(window, [
		'id',
		'name',
		'state',
		'starts_at',
		'duration_minutes',
		'timezone',
		'recurrence',
		'next_run_at',
		'monitor_ids',
		'monitor_tags',
	]);
}

export function simplifyStatusPage(page: IDataObject): IDataObject {
	return pick(page, [
		'id',
		'name',
		'slug',
		'url',
		'public',
		'overall_status',
		'incident_count',
		'component_count',
		'updated_at',
	]);
}

export function simplifyAnnouncement(announcement: IDataObject): IDataObject {
	const updates = Array.isArray(announcement.updates) ? announcement.updates : [];
	return {
		...pick(announcement, [
			'id',
			'type',
			'title',
			'status',
			'severity',
			'body',
			'resolved_at',
			'created_at',
			'updated_at',
		]),
		update_count: updates.length,
	};
}

/** One live check: the verdict and the check's own result, without the allowance bookkeeping. */
export function simplifyDiagnosticRun(run: IDataObject): IDataObject {
	const location = (run.location ?? {}) as IDataObject;
	const grade = (run.grade ?? null) as IDataObject | null;
	return {
		tool: run.tool,
		target: run.target,
		success: run.success,
		error: run.error ?? null,
		location: location.name ?? null,
		region: location.region ?? null,
		duration_ms: run.duration_ms,
		grade: grade?.letter ?? null,
		remaining_this_hour: run.remaining ?? null,
		result: run.result,
	};
}

/** Diagnose Target: the verdict, its findings and one line per underlying check. */
export function simplifyDiagnosis(diagnosis: IDataObject): IDataObject {
	const verdict = (diagnosis.verdict ?? {}) as IDataObject;
	const checks = Array.isArray(diagnosis.checks) ? (diagnosis.checks as IDataObject[]) : [];
	return {
		target: diagnosis.target,
		verdict: verdict.status ?? null,
		summary: verdict.summary ?? null,
		findings: verdict.findings ?? [],
		checks: checks.map((check) => ({
			check: check.check,
			status: check.status,
			success: check.success ?? null,
			location: ((check.location ?? {}) as IDataObject).name ?? null,
			grade: ((check.grade ?? {}) as IDataObject).letter ?? null,
			detail: check.error ?? check.detail ?? check.reason ?? null,
		})),
		duration_ms: diagnosis.duration_ms,
	};
}
