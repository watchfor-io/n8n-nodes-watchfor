# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-05

### Added

- **Maintenance Window → End Now**. A deploy that finished early used to leave its maintenance
  window running: Update with Enabled off brought alerts back, but the time up to the planned end
  still counted as maintenance and was left out of uptime and SLA, and Delete removed the window
  from the record. End Now ends a running window at this moment: alerts resume at once, the
  uptime exclusion stops now, the window stays on record, and a recurring window ends only the
  current run. The output is the window with `ended_at` and `planned_end_at`. A window that is not
  running is refused and nothing changes; the node then says how to cancel a planned window
  instead. An optional Idempotency Key makes a retry return the first answer instead of the
  refusal. Also available to AI agents that use the node as a tool.

## [0.1.2] - 2026-12-05

### Added

- `examples/incident-command-center.json`: a critical incident from the first alert to the
  post-mortem draft. Live HTTP checks from three regions plus TLS and DNS, commits from the hour
  before, a summary from a chat model with a template fallback, a Jira issue and a Slack message,
  an escalation after 10 minutes without an acknowledgement, and on resolve a reply in the Slack
  thread, a Jira comment and a WatchFor post-mortem draft. It is the new README hero image.

## [0.1.1] - 2026-12-05

First release on npm. `0.1.0` was tagged but never reached npm: publishing
with provenance needs `access: public` for a new package, now set in
`publishConfig`. No code changes since `0.1.0`.

## [0.1.0] - 2026-12-05

First release.

### Added

- **WatchFor** node with 19 resources and 83 operations over the WatchFor REST API:
  monitors (all 35 types, config fields loaded per type, bulk pause/resume/delete,
  Run Check Now, checks, uptime), incidents (acknowledge, resolve, post-mortems,
  uptime exclusion, stats), alert rules, live diagnostics (the 29 checks and
  Diagnose Target), maintenance windows, status pages, components, announcements,
  contacts, contact groups, hosts and metrics, reports and report schedules,
  notification delivery log, on-call schedules, third-party services, variables,
  activity log, plan and summary.
- **WatchFor Trigger** (polling): incident opened, acknowledged or resolved, monitor
  status changed, certificate or domain expiring. Never emits the same event twice.
- **WatchFor API** credential with a connection test and an optional base URL.
- Searchable pickers, dashboard-URL and ID input for monitors, incidents, status pages
  and hosts; monitor types, locations, contact groups, checks and alert metrics are
  loaded from the account.
- Usable as an AI Agent tool.
- 429 handling with `Retry-After`, cursor pagination with Return All and Limit,
  readable API errors, Continue On Fail support, idempotency keys.
- The trigger finds new incidents by id rather than by time, works through bursts over several
  polls (open, acknowledged, resolved and closed incidents alike) and reads every SSL and Domain
  monitor when the organization has more expiring items than the summary lists.
- Plain-http Base URLs are refused; a Base URL without `/api/v1` gets a hint instead of a
  misleading "not found".
- Ten example workflows in `examples/`, including three built on live checks: incident
  enrichment, a weekly domain health audit and a DNS propagation check.
- Quality bar in `QUALITY.md`; description snapshot tests, a contract test against the live
  OpenAPI document (pull requests and weekly), and a live smoke test script.
