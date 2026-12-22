# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- **WatchFor Trigger:** Days Before Expiry is marked as required. The default stays 14.

## [0.3.0] - 2026-12-08

### Changed

- **WatchFor node version 2**, from n8n's review for verified community nodes. Optional settings
  such as Idempotency Key, Period, Range, Reason, Note or the location of a live check sat at the
  top of the form between the required fields, so a form did not show what an operation needs
  and what it can take. In version 2 they are in a collection: **Additional Fields** on Create,
  **Update Fields** on Update, **Filters** on Get Many and **Options** everywhere else. An option
  you do not add is not sent and WatchFor applies its own default, which the option's description
  names. Two defaults differ from version 1 because version 1 always sent 30 days: Monitor →
  Get Uptime without a Period covers the last 24 hours, Incident → Get Stats the last 7 days. The
  README lists every moved parameter under "Node versions".
- **Create monitor**: Target is required, so a missing target is flagged in the editor instead of
  coming back from the API. It is hidden for Heartbeat monitors, which get a ping URL instead.
- **Variable → Set**: in version 2 Value is required, and the Secret toggle is a required
  **Store As** choice, **Secret (Write-Only)** (default) or **Plain**. It stays at the top level
  and is always sent: left out, WatchFor would keep an existing variable's kind and store a new
  one as plain text.
- **Announcement → Update** stops before the request when only one of Update Message and Status
  is set, and says that they go together, instead of passing on the API's 400.
- Notices on the forms are gone except the short warning about the agent token on Host → Create
  and Rotate Token. What live checks and Run Check Now cost is in the operation descriptions,
  which AI agents read too; where alert metrics come from is in the Metric field. Plan features,
  the polling trigger versus the Webhook channel and the agent install command are in the README
  (new sections: Setup, Plans and limits, Webhook trigger setup, Host agent install, Node
  versions).
- The example workflows use node version 2.

### Compatibility

- Workflows built with 0.1.x and 0.2.0 keep node version 1, with its layout and its defaults, and
  send the same requests as before, with one difference: Announcement → Update with only one of
  Update Message and Status now stops with a node error that says they go together, before the
  request, where it used to send the request and get the API's 400 back. New WatchFor nodes get
  version 2. The trigger and the credential did not change version.
- Letting n8n update a saved node from version 1 to version 2 does not carry over the values of
  the moved parameters (Period, Idempotency Key, Location, Check Options and the others in the
  README's "Node versions" table); enter them again in their new place.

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
