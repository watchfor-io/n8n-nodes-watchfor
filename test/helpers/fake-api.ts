import type { IDataObject } from 'n8n-workflow';
import type { RecordedRequest } from './context';
import { assertMatchesOpenApi } from './openapi';

export interface FakeApi {
	incidents: IDataObject[];
	monitors: IDataObject[];
	summary?: IDataObject;
	/** Monitor detail answers (with `latest`) by id. */
	details?: Record<string, IDataObject>;
}

/**
 * A small in-memory WatchFor that answers the endpoints the trigger reads, newest incident first
 * like the API. Every request is checked against an OpenAPI document (the vendored copy by default).
 */
export function fakeApi(api: FakeApi, check: (request: RecordedRequest) => void = assertMatchesOpenApi) {
	return (request: RecordedRequest) => {
		check(request);
		const { url, qs } = request;
		const page = (rows: IDataObject[]) => {
			const start = qs.cursor ? Number(qs.cursor) : 0;
			const limit = Number(qs.limit ?? 50);
			const slice = rows.slice(start, start + limit);
			const more = start + limit < rows.length;
			return { body: { data: slice, has_more: more, next_cursor: more ? String(start + limit) : null } };
		};
		if (url === '/incidents') {
			let rows = [...api.incidents].sort((a, b) => Number(b.id) - Number(a.id));
			if (qs.status) rows = rows.filter((row) => row.status === qs.status);
			if (qs.severity) rows = rows.filter((row) => row.severity === qs.severity);
			if (qs.monitor_id) rows = rows.filter((row) => (row.monitor as IDataObject).id === qs.monitor_id);
			// Like the API: since/until compare with started_at, the first failing check.
			if (qs.since) rows = rows.filter((row) => String(row.started_at) >= String(qs.since));
			if (qs.until) rows = rows.filter((row) => String(row.started_at) < String(qs.until));
			return page(rows);
		}
		const single = url.match(/^\/incidents\/(\d+)$/);
		if (single) {
			const row = api.incidents.find((incident) => String(incident.id) === single[1]);
			return row ? { body: row } : { statusCode: 404, body: { error: { code: 'not_found', message: 'Incident not found' } } };
		}
		if (url === '/monitors') {
			let rows = api.monitors;
			if (qs.tag) rows = rows.filter((row) => ((row.tags as string[]) ?? []).includes(String(qs.tag)));
			if (qs.type) rows = rows.filter((row) => row.type === qs.type);
			return page(rows);
		}
		const monitor = url.match(/^\/monitors\/([^/]+)$/);
		if (monitor && api.details?.[monitor[1]]) return { body: api.details[monitor[1]] };
		if (url === '/summary') return { body: api.summary ?? {} };
		return { statusCode: 404, body: { error: { code: 'not_found', message: `Unexpected ${url}` } } };
	};
}
