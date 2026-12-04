import { describe, expect, it } from 'vitest';
import {
	simplifyAnnouncement,
	simplifyCheck,
	simplifyDiagnosis,
	simplifyDiagnosticRun,
	simplifyHost,
	simplifyIncident,
	simplifyMaintenanceWindow,
	simplifyMonitor,
	simplifyStatusPage,
} from '../nodes/WatchFor/helpers';
import { expiryFromMonitor } from '../nodes/WatchForTrigger/state';

// Simplified outputs are what most workflows map from. Their field names are part of the node's
// contract (QUALITY.md §5): a change here needs a deliberate snapshot update.
const monitor = { id: 'm1', object: 'monitor', name: 'API', type: 'http', target: 'https://example.com', status: 'down', status_reason: 'critical_incident', status_since: '2026-12-04T10:00:00Z', interval_seconds: 60, tags: ['prod'], current_incident: { id: 7 }, config: { method: 'GET' }, alerting_state: {}, locations: ['l1'] };
const incident = { id: 7, object: 'incident', status: 'firing', severity: 'critical', message: 'HTTP 503', monitor: { id: 'm1', name: 'API' }, rule: { name: 'Status code' }, started_at: '2026-12-04T10:00:00Z', acknowledged_at: null, resolved_at: null, duration_seconds: null, timeline: [], trigger: {} };
const host = { id: 'h1', name: 'web-1', status: 'online', last_seen_at: '2026-12-04T10:00:00Z', os: 'Ubuntu 24.04', agent_version: '0.9.3', tags: [], metrics: { cpu_pct: 12, memory_pct: 40, disk_pct: 55 }, addresses: {} };
const check = { run_id: 'r1', timestamp: '2026-12-04T10:00:00Z', success: false, duration_ms: 812, location_name: 'Frankfurt, Germany', location_country_code: 'DE', status_code: 503, error: 'HTTP 503', target: 'https://example.com', event: 'fail', dns_rcode: 'NOERROR' };
const window = { id: 'w1', name: 'Deploy', state: 'upcoming', starts_at: '2027-01-15T02:00:00Z', duration_minutes: 30, timezone: 'UTC', recurrence: 'once', next_run_at: null, monitor_ids: [], monitor_tags: ['api'], suppress_alerts: true };
const page = { id: 'p1', name: 'Acme', slug: 'acme', url: 'https://status.example', public: true, overall_status: 'operational', incident_count: 0, component_count: 3, updated_at: '2026-12-04T10:00:00Z', theme: 'auto' };
const announcement = { id: 'a1', type: 'incident', title: 'Degraded', status: 'monitoring', severity: 'minor', body: 'Fix rolling out', resolved_at: null, created_at: '2026-12-04T10:00:00Z', updated_at: '2026-12-04T10:05:00Z', updates: [{}, {}] };
const run = { tool: 'ssl-check', target: 'example.com', success: true, error: null, location: { name: 'Frankfurt, Germany', region: 'Europe' }, duration_ms: 500, grade: { letter: 'A' }, remaining: 24, result: { days_until_expiry: 41 }, allowance: {} };
const diagnosis = { target: 'example.com', verdict: { status: 'ok', summary: 'All good', findings: [] }, checks: [{ check: 'ping', status: 'ok', success: true, location: { name: 'Frankfurt, Germany' }, grade: null }], duration_ms: 3000 };

describe('simplified outputs', () => {
	it('keeps the same fields', () => {
		expect({
			monitor: simplifyMonitor(monitor),
			incident: simplifyIncident(incident),
			host: simplifyHost(host),
			check: simplifyCheck(check),
			maintenanceWindow: simplifyMaintenanceWindow(window),
			statusPage: simplifyStatusPage(page),
			announcement: simplifyAnnouncement(announcement),
			diagnosticRun: simplifyDiagnosticRun(run),
			diagnosis: simplifyDiagnosis(diagnosis),
			expiry: expiryFromMonitor({ id: 'm1', name: 'TLS', target: 'example.com', latest: { kind: 'ssl', days_until_expiry: 5, not_after: '2026-12-09T00:00:00Z' } }),
		}).toMatchSnapshot();
	});
});
