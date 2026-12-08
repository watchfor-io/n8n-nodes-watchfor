// In-memory stand-in for the WatchFor REST API, used to exercise write operations from a real
// n8n instance without touching a real organization. Every request is checked against the
// OpenAPI document (method + path, query parameters, body fields); a mismatch answers 400 and is
// logged, so a wrong request shape fails the run instead of passing silently.
//
// Usage: node test/mock-server/server.mjs <openapi.json> [port]
// Control endpoints (not part of the WatchFor API):
//   POST /__mock/incidents   {"monitorId": "...", "severity": "critical", "startedAt": "<iso>"}  -> opens an incident
//                            (startedAt lets a test backdate it like WatchFor does: first failing check)
//   POST /__mock/monitor-status {"id": "...", "status": "down"}           -> changes a monitor status
//   GET  /__mock/log                                                      -> every request seen
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const spec = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const port = Number(process.argv[3] ?? 4010);
const PREFIX = '/api/v1';
// Public catalog answers (monitor types, live checks, locations) copied from the real API.
const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => JSON.parse(readFileSync(join(fixtures, `${name}.json`), 'utf8'));
const CATALOG = { monitorTypes: fixture('monitor-types'), diagnostics: fixture('diagnostics'), locations: fixture('locations') };

const resolve = (node) => {
	if (!node || !node.$ref) return node;
	const target = node.$ref.replace(/^#\//, '').split('/').reduce((v, k) => v[k], spec);
	return resolve(target);
};
const routes = Object.entries(spec.paths)
	.map(([path, methods]) => ({
		path,
		params: (path.match(/\{/g) ?? []).length,
		regex: new RegExp(`^${path.replace(/\{[^}]+\}/g, '([^/]+)')}$`),
		methods,
	}))
	.sort((a, b) => a.params - b.params);

function props(schema) {
	const s = resolve(schema);
	if (!s) return { properties: {}, required: [] };
	if (s.allOf) {
		return s.allOf.map(props).reduce((a, p) => ({ properties: { ...a.properties, ...p.properties }, required: [...a.required, ...p.required] }), { properties: {}, required: [] });
	}
	return { properties: s.properties ?? {}, required: s.required ?? [] };
}

function validate(method, path, query, body) {
	const route = routes.find((r) => r.regex.test(path));
	if (!route) return `No OpenAPI path for ${method} ${path}`;
	const op = route.methods[method.toLowerCase()];
	if (!op) return `${method} not defined for ${route.path}`;
	const declared = new Set((op.parameters ?? []).map(resolve).filter((p) => p.in === 'query').map((p) => p.name));
	for (const key of Object.keys(query)) if (!declared.has(key)) return `Query parameter ${key} not declared for ${route.path}`;
	if (body !== undefined) {
		const rb = resolve(op.requestBody);
		const schema = rb?.content?.['application/json']?.schema;
		if (!schema) return `${route.path} takes no body`;
		const { properties, required } = props(schema);
		for (const key of Object.keys(body)) if (!(key in properties)) return `Body field ${key} not in schema of ${method} ${route.path}`;
		for (const key of required) if (!(key in body)) return `Required body field ${key} missing for ${method} ${route.path}`;
	}
	return null;
}

const now = () => new Date().toISOString();
const db = {
	monitors: new Map(),
	rules: new Map(),
	windows: new Map(),
	pages: new Map(),
	components: new Map(),
	announcements: new Map(),
	contacts: new Map(),
	groups: new Map(),
	variables: new Map(),
	hosts: new Map(),
	incidents: new Map(),
	postmortems: new Map(),
	schedules: new Map([
		['weekly', { object: 'report_schedule', frequency: 'weekly', enabled: false, recipients: [], suppressed_recipients: [] }],
		['monthly', { object: 'report_schedule', frequency: 'monthly', enabled: false, recipients: [], suppressed_recipients: [] }],
	]),
	nextIncident: 1000,
	log: [],
};

const err = (status, code, message) => ({ status, body: { error: { code, message } } });
const list = (rows) => ({ status: 200, body: { object: 'list', data: rows, has_more: false, next_cursor: null } });
const ok = (body, status = 200) => ({ status, body });
const gone = (id) => ok({ object: 'deleted', id, deleted: true });
const LOCATIONS = CATALOG.locations.data;

function monitorView(m) {
	return { object: 'monitor', ...m, current_incident: [...db.incidents.values()].find((i) => i.monitor.id === m.id && i.status !== 'resolved') ?? null };
}

function handle(method, path, query, body) {
	let m;
	// ---- control endpoints
	if (path === '/__mock/log') return ok({ data: db.log });
	if (path === '/__mock/incidents' && method === 'POST') {
		const monitor = db.monitors.get(body.monitorId);
		const id = db.nextIncident++;
		const incident = { id, object: 'incident', status: 'firing', severity: body.severity ?? 'critical', message: body.message ?? 'HTTP status code outside 2xx, 3xx', rule: { name: 'Unexpected Status Code', metric: 'status_code', operator: 'not_in_groups', value: '["2xx","3xx"]' }, monitor: { id: monitor?.id ?? body.monitorId, name: monitor?.name ?? 'unknown' }, started_at: body.startedAt ?? now(), acknowledged_at: null, resolved_at: null, timeline: [], also_failing: [], fire_count: 1, flapping: false, duration_seconds: null, during_maintenance: false, excluded_from_uptime: false };
		db.incidents.set(id, incident);
		if (monitor) monitor.status = incident.severity === 'critical' ? 'down' : 'degraded';
		return ok(incident, 201);
	}
	if (path === '/__mock/monitor-status' && method === 'POST') {
		const monitor = db.monitors.get(body.id);
		if (!monitor) return err(404, 'not_found', 'Monitor not found');
		monitor.status = body.status;
		monitor.status_since = now();
		return ok(monitorView(monitor));
	}

	const problem = validate(method, path, query, body);
	if (problem) return err(400, 'invalid_request', `MOCK SPEC CHECK: ${problem}`);

	// ---- account
	if (path === '/me') return ok({ object: 'api_key_identity', organization: { id: 'org-mock', name: 'Mock org', slug: 'mock' }, scope: 'write' });
	if (path === '/locations') return list(LOCATIONS);
	if (path === '/meta/monitor-types') {
		const data = query.type ? CATALOG.monitorTypes.data.filter((t) => t.type === query.type) : CATALOG.monitorTypes.data;
		if (query.type && data.length === 0) return err(400, 'invalid_request', `Unknown monitor type: ${query.type}`);
		return ok({ ...CATALOG.monitorTypes, data });
	}
	if (path === '/diagnostics' && method === 'GET') return ok(CATALOG.diagnostics);
	if (path === '/plan') return ok({ object: 'plan', name: 'Mock', limits: { max_monitors: 100, api_requests_per_minute: 60, run_now_per_hour: 1 }, usage: { monitors: db.monitors.size } });
	if (path === '/reports' && method === 'GET') return ok({ object: 'report', meta: { period: { label: 'Last 7 days' } }, summary: {}, monitors: [...db.monitors.values()].map((m) => ({ monitorId: m.id, name: m.name, type: m.type, uptimePct: 100, incidents: 0 })), totalMonitors: db.monitors.size, insights: [] });
	if (path === '/notifications' || path === '/activity' || path === '/on-call') return list([]);
	if (path === '/incidents/stats' && method === 'GET') {
		const incidents = [...db.incidents.values()];
		return ok({ object: 'incident_stats', period: query.period ?? '7d', total: incidents.length, critical: incidents.filter((i) => i.severity === 'critical').length, warning: incidents.filter((i) => i.severity === 'warning').length, mttr_seconds: null, mtbf_seconds: null, counts: [], top_unstable_monitors: [] });
	}
	if (path === '/third-party-services' && method === 'GET') {
		const services = [
			{ object: 'third_party_service', slug: 'github', name: 'GitHub', category: 'Developer' },
			{ object: 'third_party_service', slug: 'cloudflare', name: 'Cloudflare', category: 'Infrastructure' },
			{ object: 'third_party_service', slug: 'stripe', name: 'Stripe', category: 'Payments' },
		];
		const q = String(query.q ?? '').toLowerCase();
		return list(q ? services.filter((s) => `${s.name} ${s.slug} ${s.category}`.toLowerCase().includes(q)) : services);
	}
	if (path === '/summary') return ok({ object: 'summary', monitors: { total: db.monitors.size }, incidents: {}, expiring: { soonest: [] } });

	// ---- monitors
	if (path === '/monitors' && method === 'GET') {
		let rows = [...db.monitors.values()].map(monitorView);
		if (query.status) rows = rows.filter((r) => r.status === query.status);
		if (query.tag) rows = rows.filter((r) => r.tags.includes(query.tag));
		return list(rows);
	}
	if (path === '/monitors' && method === 'POST') {
		const id = randomUUID();
		const monitor = { id, name: body.name, type: body.type, target: body.target ?? 'heartbeat', description: body.description ?? null, interval_seconds: body.interval, status: body.isPaused ? 'paused' : 'unknown', active: !body.isPaused, scheduling_strategy: body.schedulingStrategy ?? 'roundrobin', locations: body.locations ?? [], tags: body.tags ?? [], config: body.config ?? {}, created_at: now(), updated_at: now(), status_since: now() };
		db.monitors.set(id, monitor);
		return ok(monitorView(monitor), 201);
	}
	if (path === '/monitors/bulk') {
		const succeeded = body.ids.filter((id) => db.monitors.has(id));
		for (const id of succeeded) {
			if (body.action === 'delete') db.monitors.delete(id);
			else db.monitors.get(id).status = body.action === 'pause' ? 'paused' : 'unknown';
		}
		return ok({ object: 'bulk_result', action: body.action, succeeded, skipped: body.ids.filter((id) => !succeeded.includes(id)), checks_queued: [] });
	}
	if ((m = path.match(/^\/monitors\/([^/]+)(\/.*)?$/))) {
		const monitor = db.monitors.get(m[1]);
		if (!monitor) return err(404, 'not_found', 'Monitor not found');
		const rest = m[2] ?? '';
		if (rest === '' && method === 'GET') {
			const type = CATALOG.monitorTypes.data.find((t) => t.type === monitor.type);
			return ok({ ...monitorView(monitor), available_metrics: type?.alert_metrics ?? [] });
		}
		if (rest === '' && method === 'PATCH') {
			const { config, interval, ...restBody } = body;
			Object.assign(monitor, restBody, interval ? { interval_seconds: interval } : {}, { updated_at: now() });
			if (config) {
				for (const [k, v] of Object.entries(config)) {
					if (v === null) delete monitor.config[k];
					else monitor.config[k] = v;
				}
			}
			return ok(monitorView(monitor));
		}
		if (rest === '' && method === 'DELETE') {
			db.monitors.delete(monitor.id);
			return gone(monitor.id);
		}
		if (rest === '/pause') { monitor.status = 'paused'; monitor.active = false; return ok(monitorView(monitor)); }
		if (rest === '/resume') { monitor.status = 'unknown'; monitor.active = true; return ok({ ...monitorView(monitor), check_queued: true, next_check_at: null }); }
		if (rest === '/check-now') return ok({ object: 'check_dispatch', monitor_id: monitor.id, status: 'queued', message: 'Check dispatched' }, 202);
		if (rest === '/expected-change') return err(400, 'invalid_request', 'Release markers cover drift alerts — MCP monitors (Tool Inventory Changed). This monitor type has none.');
		if (rest === '/uptime') return ok({ object: 'uptime', monitor_id: monitor.id, period: query.period, uptime_percent: 100 });
		if (rest === '/checks') return ok({ object: 'list', data: [], has_more: false, next_cursor: null, locations: [] });
		if (rest === '/alert-rules' && method === 'GET') return list([...db.rules.values()].filter((r) => r.monitor_id === monitor.id));
		if (rest === '/alert-rules' && method === 'POST') {
			const rule = { id: randomUUID(), object: 'alert_rule', monitor_id: monitor.id, name: body.name, metric: body.metric, operator: body.operator, value: body.value, severity: body.severity ?? 'critical', failure_threshold: body.failureThreshold ?? 1, min_failed_probes: body.minFailedProbes ?? 1, enabled: true, is_system: false, created_at: now(), updated_at: now() };
			db.rules.set(rule.id, rule);
			return ok(rule, 201);
		}
		if ((m = rest.match(/^\/alert-rules\/([^/]+)$/))) {
			const rule = db.rules.get(m[1]);
			if (!rule) return err(404, 'not_found', 'Alert rule not found');
			if (method === 'GET') return ok(rule);
			if (method === 'PATCH') { Object.assign(rule, body, { updated_at: now() }); return ok(rule); }
			if (method === 'DELETE') { db.rules.delete(rule.id); return gone(rule.id); }
		}
	}

	// ---- incidents
	if (path === '/incidents' && method === 'GET') {
		let rows = [...db.incidents.values()].sort((a, b) => b.id - a.id);
		if (query.status) rows = rows.filter((r) => r.status === query.status);
		if (query.severity) rows = rows.filter((r) => r.severity === query.severity);
		if (query.monitor_id) rows = rows.filter((r) => r.monitor.id === query.monitor_id);
		if (query.since) rows = rows.filter((r) => r.started_at >= query.since);
		const limit = Number(query.limit ?? 50);
		const start = query.cursor ? Number(query.cursor) : 0;
		const page = rows.slice(start, start + limit);
		const more = start + limit < rows.length;
		return ok({ object: 'list', data: page, has_more: more, total: rows.length, next_cursor: more ? String(start + limit) : null });
	}
	if ((m = path.match(/^\/incidents\/(\d+)(\/.*)?$/))) {
		const incident = db.incidents.get(Number(m[1]));
		if (!incident) return err(404, 'not_found', 'Incident not found');
		const rest = m[2] ?? '';
		const monitor = db.monitors.get(incident.monitor.id);
		if (rest === '') return ok(incident);
		if (rest === '/acknowledge') {
			if (incident.status === 'resolved') return err(409, 'conflict', 'Cannot acknowledge a resolved incident');
			incident.status = 'acknowledged';
			incident.acknowledged_at ??= now();
			return ok(incident);
		}
		if (rest === '/resolve') {
			incident.status = 'resolved';
			incident.resolved_at = now();
			if (monitor) monitor.status = 'up';
			return ok(incident, 202);
		}
		if (rest === '/exclude') { incident.excluded_from_uptime = true; incident.exclusion_reason = body?.reason ?? null; return ok(incident); }
		if (rest === '/include') { incident.excluded_from_uptime = false; incident.exclusion_reason = null; return ok(incident); }
		if (rest === '/mark-maintenance') return ok({ object: 'maintenance_marking', incident_id: incident.id, maintenance_window: { id: randomUUID(), object: 'maintenance_window', name: 'Retroactive maintenance' } }, 201);
		if (rest === '/postmortem' && method === 'GET') {
			const pm = db.postmortems.get(incident.id);
			return pm ? ok(pm) : err(404, 'not_found', 'This incident has no post-mortem yet — PATCH creates it');
		}
		if (rest === '/postmortem' && method === 'PATCH') {
			const existing = db.postmortems.get(incident.id);
			const pm = existing ?? { id: randomUUID(), object: 'postmortem', incident_id: incident.id, title: null, status: 'draft', is_public: false, sections: {}, body: '', timeline: [], action_items: [], created_at: now() };
			const { sections, add_timeline: timeline, add_action_items: items, ...fields } = body;
			Object.assign(pm, fields, { updated_at: now() });
			if (sections) Object.assign(pm.sections, sections);
			if (timeline) pm.timeline.push(...timeline);
			if (items) pm.action_items.push(...items.map((i) => ({ id: randomUUID(), status: 'open', ...i })));
			db.postmortems.set(incident.id, pm);
			return ok(pm, existing ? 200 : 201);
		}
	}

	// ---- maintenance windows
	if (path === '/maintenance-windows' && method === 'GET') return list([...db.windows.values()]);
	if (path === '/maintenance-windows' && method === 'POST') {
		const w = { id: randomUUID(), object: 'maintenance_window', name: body.name, description: body.description ?? null, monitor_ids: body.monitorIds ?? [], monitor_tags: body.monitorTags ?? [], starts_at: body.startsAt, duration_minutes: body.durationMinutes, timezone: body.timezone ?? 'UTC', recurrence: body.recurrence ?? 'once', suppress_alerts: body.suppressAlerts ?? true, exclude_from_sla: body.excludeFromSla ?? true, enabled: true, state: Date.parse(body.startsAt) <= Date.now() ? 'active' : 'upcoming', created_at: now(), updated_at: now() };
		db.windows.set(w.id, w);
		return ok(w, 201);
	}
	if ((m = path.match(/^\/maintenance-windows\/([^/]+)\/complete$/)) && method === 'POST') {
		const w = db.windows.get(m[1]);
		if (!w) return err(404, 'not_found', 'Maintenance window not found');
		const start = Date.parse(w.starts_at);
		const plannedEnd = start + w.duration_minutes * 60_000;
		const running = w.enabled && w.state !== 'ended' && start <= Date.now() && Date.now() < plannedEnd;
		if (!running) return err(409, 'conflict', `This maintenance window is not running (${w.state})`);
		Object.assign(w, { state: 'ended', next_run_at: null, updated_at: now() });
		return ok({ ...w, ended_at: now(), planned_end_at: new Date(plannedEnd).toISOString() });
	}
	if ((m = path.match(/^\/maintenance-windows\/([^/]+)$/))) {
		const w = db.windows.get(m[1]);
		if (!w) return err(404, 'not_found', 'Maintenance window not found');
		if (method === 'GET') return ok(w);
		if (method === 'PATCH') {
			Object.assign(w, { name: body.name ?? w.name, enabled: body.enabled ?? w.enabled, updated_at: now() });
			if (body.enabled === false) w.state = 'disabled';
			return ok(w);
		}
		if (method === 'DELETE') { db.windows.delete(w.id); return gone(w.id); }
	}

	// ---- status pages, components, announcements
	if (path === '/status-pages' && method === 'GET') return list([...db.pages.values()]);
	if (path === '/status-pages' && method === 'POST') {
		const p = { id: randomUUID(), object: 'status_page', slug: body.slug, name: body.name, description: body.description ?? null, public: body.isPublic ?? true, url: `https://status.example/${body.slug}`, overall_status: 'operational', incident_count: 0, component_count: 0, components: [], created_at: now(), updated_at: now() };
		db.pages.set(p.id, p);
		return ok(p, 201);
	}
	if ((m = path.match(/^\/status-pages\/([^/]+)(\/.*)?$/))) {
		const page = db.pages.get(m[1]);
		if (!page) return err(404, 'not_found', 'Status page not found');
		const rest = m[2] ?? '';
		if (rest === '' && method === 'GET') return ok(page);
		if (rest === '' && method === 'PATCH') { Object.assign(page, { name: body.name ?? page.name, description: body.description ?? page.description, theme: body.theme ?? page.theme, updated_at: now() }); return ok(page); }
		if (rest === '' && method === 'DELETE') { db.pages.delete(page.id); return gone(page.id); }
		if (rest === '/components' && method === 'GET') return list([...db.components.values()].filter((c) => c.page === page.id));
		if (rest === '/components' && method === 'POST') {
			const c = { id: randomUUID(), object: 'status_page_component', page: page.id, name: body.name, description: body.description ?? null, display_mode: body.displayMode ?? 'rolled_up', monitor_ids: body.monitorIds ?? [], monitor_tags: body.monitorTags ?? [], status: 'up' };
			db.components.set(c.id, c);
			return ok(c, 201);
		}
		if ((m = rest.match(/^\/components\/([^/]+)$/))) {
			const c = db.components.get(m[1]);
			if (!c) return err(404, 'not_found', 'Component not found');
			if (method === 'GET') return ok(c);
			if (method === 'PATCH') { Object.assign(c, { name: body.name ?? c.name, display_mode: body.displayMode ?? c.display_mode }); return ok(c); }
			if (method === 'DELETE') { db.components.delete(c.id); return gone(c.id); }
		}
		if (rest === '/announcements' && method === 'GET') return list([...db.announcements.values()].filter((a) => a.page === page.id));
		if (rest === '/announcements' && method === 'POST') {
			const a = { id: randomUUID(), object: 'announcement', page: page.id, type: 'incident', title: body.title, body: body.body, status: body.status ?? 'investigating', severity: body.severity ?? 'minor', affected_component_ids: body.affectedComponentIds ?? [], affected_monitor_ids: body.affectedMonitorIds ?? [], updates: [{ id: randomUUID(), body: body.body, status: body.status ?? 'investigating', created_at: now() }], resolved_at: null, created_at: now(), updated_at: now() };
			db.announcements.set(a.id, a);
			return ok(a, 201);
		}
		if ((m = rest.match(/^\/announcements\/([^/]+)$/))) {
			const a = db.announcements.get(m[1]);
			if (!a) return err(404, 'not_found', 'Announcement not found');
			if (method === 'GET') return ok(a);
			if (method === 'PATCH') {
				if (body.body) a.updates.push({ id: randomUUID(), body: body.body, status: body.status ?? a.status, created_at: now() });
				Object.assign(a, { status: body.status ?? a.status, title: body.title ?? a.title, updated_at: now() });
				if (a.status === 'resolved') a.resolved_at = now();
				return ok(a);
			}
			if (method === 'DELETE') { db.announcements.delete(a.id); return gone(a.id); }
		}
	}

	// ---- contacts and groups
	const crud = (map, base, make, label) => {
		if (path === base && method === 'GET') return list([...map.values()]);
		if (path === base && method === 'POST') { const row = make(body); map.set(row.id, row); return ok(row, 201); }
		const mm = path.match(new RegExp(`^${base}/([^/]+)$`));
		if (mm) {
			const row = map.get(mm[1]);
			if (!row) return err(404, 'not_found', `${label} not found`);
			if (method === 'GET') return ok(row);
			if (method === 'PATCH') { Object.assign(row, body, { updated_at: now() }); return ok(row); }
			if (method === 'DELETE') { map.delete(row.id); return gone(row.id); }
		}
		return null;
	};
	const contactResult = crud(db.contacts, '/contacts', (b) => ({ id: randomUUID(), object: 'contact', name: b.name, email: b.email, phone: b.phone ?? null, groups: (b.groupIds ?? []).map((id) => ({ id })), created_at: now(), updated_at: now() }), 'Contact');
	if (contactResult) return contactResult;
	const groupResult = crud(db.groups, '/contact-groups', (b) => ({ id: randomUUID(), object: 'contact_group', name: b.name, description: b.description ?? null, is_default: false, member_count: (b.contactIds ?? []).length, members: [], created_at: now(), updated_at: now() }), 'Contact group');
	if (groupResult) return groupResult;

	// ---- variables
	if (path === '/variables') return ok({ object: 'list', data: [...db.variables.values()], has_more: false, next_cursor: null, secrets_available: true, undefined_refs: [] });
	if ((m = path.match(/^\/variables\/([^/]+)$/))) {
		const name = decodeURIComponent(m[1]);
		if (method === 'PUT') {
			const existed = db.variables.has(name);
			const v = { object: 'variable', name, secret: Boolean(body.secret), value: body.secret ? null : body.value, updated_at: now(), used_by: [], checks_updated: 0 };
			db.variables.set(name, v);
			return ok(v, existed ? 200 : 201);
		}
		if (method === 'DELETE') {
			if (!db.variables.delete(name)) return err(404, 'not_found', 'Variable not found');
			return gone(name);
		}
	}

	// ---- hosts
	if (path === '/hosts' && method === 'GET') return list([...db.hosts.values()]);
	if (path === '/hosts' && method === 'POST') {
		const h = { id: randomUUID(), object: 'host', name: body.name, host_id: `h-${Date.now()}`, description: body.description ?? null, status: 'never', tags: [], created_at: now(), metrics: {} };
		db.hosts.set(h.id, h);
		return ok({ ...h, token: `wfh_mock_${randomUUID()}` }, 201);
	}
	if ((m = path.match(/^\/hosts\/([^/]+)(\/.*)?$/))) {
		const h = db.hosts.get(m[1]);
		if (!h) return err(404, 'not_found', 'Host not found');
		if (!m[2] && method === 'GET') return ok(h);
		if (!m[2] && method === 'DELETE') { db.hosts.delete(h.id); return gone(h.id); }
		if (m[2] === '/rotate-token') return ok({ ...h, token: `wfh_mock_${randomUUID()}` });
	}

	// ---- report schedules
	if (path === '/reports/schedules') return list([...db.schedules.values()]);
	if ((m = path.match(/^\/reports\/schedules\/(weekly|monthly)$/))) {
		const s = db.schedules.get(m[1]);
		if (body.recipients !== undefined) s.recipients = body.recipients;
		if (body.enabled !== undefined) s.enabled = body.enabled;
		if (s.enabled && s.recipients.length === 0) return err(400, 'invalid_request', 'Enabling a report email needs at least one recipient');
		return ok(s);
	}

	return err(501, 'not_implemented', `Mock does not implement ${method} ${path}`);
}

createServer((req, res) => {
	let raw = '';
	req.on('data', (chunk) => (raw += chunk));
	req.on('end', () => {
		const url = new URL(req.url, 'http://mock');
		const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
		const query = Object.fromEntries(url.searchParams.entries());
		let body;
		if (raw) {
			try { body = JSON.parse(raw); } catch { body = undefined; }
		}
		const auth = req.headers.authorization ?? '';
		let result;
		if (!path.startsWith('/__mock') && auth !== 'Bearer wf_live_mock_key') {
			result = err(401, 'unauthorized', 'Invalid API key');
		} else {
			try { result = handle(req.method, path, query, body); } catch (e) { result = err(500, 'internal_error', String(e)); }
		}
		db.log.push({ at: now(), method: req.method, path, query, body, status: result.status, idempotencyKey: req.headers['idempotency-key'] ?? null });
		res.writeHead(result.status, { 'content-type': 'application/json', 'ratelimit-limit': '60', 'ratelimit-remaining': '59' });
		res.end(JSON.stringify(result.body));
	});
}).listen(port, '127.0.0.1', () => console.log(`WatchFor mock API on http://127.0.0.1:${port}${PREFIX}`));
