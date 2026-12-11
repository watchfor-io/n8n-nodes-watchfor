# n8n-nodes-watchfor

[![CI](https://github.com/watchfor-io/n8n-nodes-watchfor/actions/workflows/ci.yml/badge.svg)](https://github.com/watchfor-io/n8n-nodes-watchfor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Verified by n8n](https://img.shields.io/badge/n8n-verified%20node-EA4B71)](https://n8n.io/integrations/watchfor/)

The [n8n](https://n8n.io) community node for [WatchFor](https://watchfor.io), uptime and
infrastructure monitoring, [verified by n8n](https://n8n.io/integrations/watchfor/). Use it to react to incidents, keep monitors in sync with your
inventory, open maintenance windows around deploys, post status page updates, pull SLA numbers
into reports, and give AI agents a way to check whether something is down.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/incident-command-center-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/incident-command-center.webp" alt="An n8n workflow in seven labelled stages: a WatchFor Trigger for new critical incidents; live HTTP checks from Frankfurt, London and N. Virginia plus TLS and DNS; GitHub commits from the hour before; an AI summary with a template fallback; a Jira issue and a Slack post; an escalation after 10 minutes without an acknowledgement; and, on resolve, a Slack thread reply, a Jira comment and a WatchFor post-mortem draft">
</picture>

<sub>[`examples/incident-command-center.json`](examples/incident-command-center.json): from the first alert to the post-mortem draft. [What each stage does](#incident-command-center).</sub>

The package has two nodes and one credential:

- **WatchFor**: 19 resources and 84 operations over the WatchFor REST API. Works as an AI Agent tool.
- **WatchFor Trigger**: starts a workflow when an incident opens, is acknowledged or resolved,
  when a monitor changes status, or when a certificate or domain is close to expiry.
- **WatchFor API** credential: an API key from Settings → API keys.

No runtime dependencies. Every request goes through n8n's own HTTP client with your credential.

[Screenshots](#screenshots) · [Setup](#setup) · [Operations](#operations) · [Trigger](#trigger) ·
[Webhook trigger setup](#webhook-trigger-setup) · [Host agent install](#host-agent-install) ·
[AI agents](#ai-agents) · [Examples](#example-workflows) · [Plans and limits](#plans-and-limits) ·
[Node versions](#node-versions) · [Compatibility](#compatibility) · [Development](#development)

## Screenshots

**Create monitor** loads the selected type's settings from WatchFor, so you add only the
fields you need (here: method, timeout and a keyword for an HTTP check).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/create-monitor-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/create-monitor.webp" alt="The Create monitor operation: name Checkout service, type HTTP / HTTPS, target https://shop.acme.example/checkout/health, locations Frankfurt, London and N. Virginia, config fields Method GET, Timeout Seconds 10 and Keyword Value, and Additional Fields with a 60-second interval and the tags shop, prod">
</picture>

**WatchFor Trigger** with **Fetch Test Event**: the most recent matching incident, without
changing the trigger's state, so you can map fields before you activate the workflow.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/trigger-fetch-test-event-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/trigger-fetch-test-event.webp" alt="The WatchFor Trigger set to Incident Opened, polling every minute, filtered to the prod tag and critical severity; Fetch Test Event returned incident 4815, HTTP 503 from 3 of 3 locations on the Payments API monitor">
</picture>

**Diagnostic → Run** sends a live check from a WatchFor probe location (picked under **Options**;
leave it out for an automatic one). With **Simplify** on you get the verdict, the grade, where it
ran from, what is left of the hourly allowance and the check's own result.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/live-check-tls-grade-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/live-check-tls-grade.webp" alt="Diagnostic Run with the SSL/TLS Grade check on shop.acme.example, with Location Frankfurt, Germany under Options; the JSON output shows success true, grade A, remaining_this_hour 8 and the TLS details">
</picture>

**As an AI Agent tool**: the WatchFor node attached three times with different operations, so
the agent can run Diagnose Target and read monitors and incidents
([`examples/is-it-down-agent.json`](examples/is-it-down-agent.json)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/ai-agent-tools-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/ai-agent-tools.webp" alt="An n8n workflow: a Chat trigger feeds an AI Agent with a chat model and three WatchFor tools: Diagnose target, List monitors and Recent incidents">
</picture>

**A smaller start**: a critical incident posts to Slack and opens a Jira issue; the resolution
posts a follow-up ([`examples/incident-to-slack-and-jira.json`](examples/incident-to-slack-and-jira.json)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/workflow-incident-to-slack-and-jira-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/workflow-incident-to-slack-and-jira.webp" alt="An n8n workflow: two WatchFor Trigger nodes, New critical incident and Incident resolved, feed Post to Slack, Create Jira issue and Post resolution to Slack nodes">
</picture>

<sub>Screenshots use demo data from a mock of the WatchFor API (n8n 2.50.7).</sub>

## Setup

Three steps: install the package, add a WatchFor API credential, then drop a **WatchFor** or
**WatchFor Trigger** node into a workflow. New nodes use node version 2; workflows built with an
earlier release keep working as they are ([Node versions](#node-versions)).

### Installation

**n8n Cloud and self-hosted n8n, from the nodes panel.** The node is verified by n8n, so it
installs from the editor: open the nodes panel (**+** or the **N** key), search for **WatchFor**,
select it under **More from the community** and choose **Install**. Only the instance owner or
an admin can install it; every member can use it afterwards. See n8n's guide:
[Install verified community nodes](https://docs.n8n.io/integrations/community-nodes/installation-and-management/install-verified-community-nodes).
n8n installs the version it has reviewed, so a new release reaches the panel once n8n has
reviewed it.

**Self-hosted n8n, by name.** Go to **Settings → Community Nodes → Install**, enter
`n8n-nodes-watchfor` and confirm
([GUI installation](https://docs.n8n.io/integrations/community-nodes/installation-and-management/gui-installation)).

**Manual install** (n8n in queue mode, or when installs from the GUI are turned off):

```bash
# as the user that runs n8n, e.g. inside the n8n container
mkdir -p ~/.n8n/nodes && cd ~/.n8n/nodes
npm install n8n-nodes-watchfor
# then restart n8n
```

### Credentials

1. In WatchFor, open **Settings → API keys** (organization owners and admins) and create a key.
   A key belongs to one organization.
   - **Read** scope: every Get operation and the trigger.
   - **Write** scope: also create, update, delete, acknowledge, resolve and live diagnostics.
2. In n8n, add a **WatchFor API** credential and paste the key (`wf_live_…`).
3. Leave **Base URL** at `https://watchfor.io/api/v1` unless you were given another address. It
   must be https and end with `/api/v1`; the node refuses plain http so the key is never sent
   unencrypted (loopback addresses are allowed for local tests).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/credential-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/credential.webp" alt="The WatchFor API credential in n8n: an API Key field (masked) and Base URL https://watchfor.io/api/v1" width="640">
</picture>

The credential test calls `GET /me`. Scopes, expiry and rotation:
[watchfor.io/docs/api/authentication](https://watchfor.io/docs/api/authentication).

## Operations

Monitors, incidents, status pages and hosts can be picked from a searchable list, pasted as a
WatchFor dashboard URL, or given by ID. Lists that change over time (monitor types, locations,
contact groups, live checks, alert metrics) are loaded from your account, so new monitor types
and checks appear without a node update.

| Resource | Operations |
| --- | --- |
| **Account** | Get (key scope and organization), Get Plan (limits and live usage), Get Summary (status counts, open incidents, expiring certificates and domains) |
| **Activity** | Get Many (audit trail with search, entity and time filters) |
| **Alert Rule** | Create, Delete, Get, Get Many, Update (metrics and operators loaded for the monitor's type) |
| **Announcement** | Create, Delete, Get, Get Many, Update (post an update or resolve) |
| **Contact** | Create, Delete, Get, Get Many, Update |
| **Contact Group** | Create, Delete, Get, Get Many, Update |
| **Diagnostic** | Diagnose Target (DNS, propagation, TLS, HTTP and ping from up to 3 regions in one call), Get Many (the 30 live checks with your remaining allowance), Run (one live check from a location you pick, or an automatic one; the check list and each check's options load from WatchFor; Simplify returns the verdict, grade, location and result) |
| **Host** | Create (returns the agent token once), Delete, Get, Get Many, Get Metrics, Rotate Token |
| **Incident** | Acknowledge, Exclude From Uptime, Get, Get Many, Get Post-Mortem, Get Stats, Include in Uptime, Mark as Maintenance, Resolve, Update Post-Mortem |
| **Location** | Get Many |
| **Maintenance Window** | Create, Delete, End Now (end a running window early: alerts resume and the uptime exclusion stops at once; the window stays on record, a recurring window keeps its next runs), Get, Get Many, Update |
| **Monitor** | Bulk Action (pause, resume or delete up to 100), Create (all 35 monitor types, config fields loaded per type), Delete, Get, Get Check, Get Checks (with per-location breakdown), Get Many, Get Types, Get Uptime, Pause, Resume, Run Check Now, Set Expected Change, Update |
| **Notification** | Get Many (alert delivery log per channel, including failures) |
| **On-Call Schedule** | Get Many (who is on call now, upcoming shifts) |
| **Report** | Get (period report: uptime, incidents, MTTR, response times, insights), Get Schedules, Update Schedule |
| **Status Page** | Create, Delete, Get, Get Many, Update |
| **Status Page Component** | Create, Delete, Get, Get Many, Update |
| **Third-Party Service** | Get, Get Many (services a status page component can mirror) |
| **Variable** | Delete, Get Many, Set (organization variables and secrets that checks read) |

Details that save time:

- **Create monitor** loads the config fields of the selected type from WatchFor (method,
  expected status codes, timeouts, keyword checks and so on). Add only the fields you need.
  When the type comes from an expression, for example a spreadsheet column, put the config in
  **Config (JSON)** instead.
- **Locations** accept IDs from the list or, in an expression, plain names such as
  `Frankfurt` or `London, United Kingdom`. An ambiguous name stops the node and lists the options.
- **Get Many** operations have **Return All** and **Limit**; the node follows WatchFor's cursor
  pages for you. Several Get operations have **Simplify**, which returns the fields most
  workflows need; turn it off for the full object.
- **Delete** operations return `{ "deleted": true, "id": "…" }` so the next node still runs.
- **Optional settings sit in a collection**: **Additional Fields** on Create, **Update Fields** on
  Update, **Filters** on Get Many, **Options** everywhere else. An option you do not add is not
  sent, so WatchFor applies its own default; each option's description names that default (for
  example Get Uptime covers the last 24 hours, Incident → Get Stats the last 7 days).
- **Idempotency Key** is available on creates (under Additional Fields) and on actions such as
  Acknowledge, Resolve or Run Check Now (under Options): a workflow retry with the same key does
  not create a second monitor or spend a second check. With several items, make the key unique
  per item with an expression such as `{{ 'create-' + $json.name }}`; one fixed key would replay
  the first item's result, or be refused when the bodies differ.
- **Target** is required on Create monitor and hidden for Heartbeat monitors, which get a ping URL
  instead (`ping_url` in the output). When **Type** comes from an expression, map **Target** too;
  an empty value is fine for Heartbeat rows.
- **Interval** is optional on Create monitor: leave it out and WatchFor uses the type's default
  for your plan. Which types need locations is decided by WatchFor too (Heartbeat, for example,
  places itself); a missing location comes back as an error that names the field.
- **Alert Rule → Create** loads metrics and operators for the selected monitor's type, with the
  exact strings the alerting engine expects; **Monitor → Get Types** lists them with example
  values.
- **Announcement → Update** posts an update when **Update Message** and **Status** are set
  together (Resolved closes the announcement); the other Update Fields edit the title, severity
  and affected components.
- **Variable → Set** always says how the value is kept: **Store As** is **Secret (Write-Only)** by
  default, so the value is never shown or returned again, or **Plain**. (Version 1 has a **Secret**
  toggle for the same choice.)

Not in the node yet: creating notification channels and changing on-call schedules and escalation
policies (all three are in the [REST API](https://watchfor.io/docs/api)). Muting alerts stays in
the WatchFor dashboard ([dashboard-only settings](https://watchfor.io/docs/api#dashboard-only)).

## Trigger

**WatchFor Trigger** polls the API on the schedule you set (every minute or slower) and never
emits the same event twice. It needs no inbound connection. For delivery within seconds, use the
Webhook alert channel instead ([Webhook trigger setup](#webhook-trigger-setup)).

| Event | Fires when | Filters |
| --- | --- | --- |
| Incident Opened | WatchFor opens a new incident (confirmed by your alert rules) | monitors, tags, severity |
| Incident Acknowledged | someone acknowledges an open incident | monitors, tags, severity |
| Incident Resolved | an incident is resolved, automatically or by a person | monitors, tags, severity |
| Monitor Status Changed | a monitor moves between up, degraded, down, paused and unknown | monitors, tags, target statuses |
| Certificate or Domain Expiring | a monitored TLS certificate or domain registration has fewer days left than you set | monitors, kind |

How it behaves:

- The first scheduled poll after activation records where things stand and emits nothing, so old
  incidents are not replayed (n8n keeps no trigger state from the activation run itself, so
  events in the first minute after activating are part of that starting point). Expiry is the
  exception: a certificate already inside the window fires on the first poll, once per expiry
  date.
- An incident that opens and resolves between two polls is still reported.
- Changing the event or its filters starts from a clean state.
- **Fetch Test Event** returns the most recent matching event without changing the state, so
  you can map fields before you activate the workflow.
- Each item carries `event` (for example `incident.opened`) and `detected_at`, then the incident
  or monitor fields. Turn off **Simplify** for the full API object.

<a id="instant-alerts-with-a-webhook"></a>

## Webhook trigger setup

The WatchFor Trigger checks the API on its schedule. For delivery within seconds, point a
WatchFor **Webhook** alert channel at an n8n **Webhook** node:

1. In n8n, add a **Webhook** node: method `POST`, **Respond** `Immediately`, and under
   **Options** turn on **Raw Body**. Activate the workflow and copy the production URL. It has
   to be reachable from the internet; WatchFor refuses private and loopback addresses.
2. In WatchFor, go to **Alerting → Channels & contacts → New channel → Webhook**, paste the URL,
   set an **HMAC Secret**, and attach the contact groups whose monitors should report to it.
   (`POST /notification-channels` in the REST API does the same from a script; the node does not
   create channels yet.)
3. WatchFor sends `POST` with `Content-Type: application/json`,
   `User-Agent: WatchFor-AlertManager/1.0` and, when a secret is set,
   `X-WatchFor-Signature: sha256=<hex>`, an HMAC-SHA256 of the raw request body. Events are
   `incident.firing` and `incident.resolved`; acknowledgements are not sent. A test send from
   the dashboard has `incident.id` = `0`.

Verify the signature before acting on the payload. Without a Code node:

- **Crypto** node: Action `Hmac`, Type `SHA256`, **Binary File** on, Binary Property `data`,
  Encoding `HEX`, Property Name `signature`, and a **Crypto** credential whose **Hmac Secret** is
  the channel's secret.
- **If** node: `{{ 'sha256=' + $json.signature }}` is equal to
  `{{ $('Webhook').item.json.headers['x-watchfor-signature'] }}`.

- Add a second condition that rejects replays:
  `{{ DateTime.fromISO($('Webhook').item.json.body.timestamp) > $now.minus({ minutes: 10 }) }}`
  is true. `timestamp` is inside the signed body, so it cannot be changed without breaking the
  signature, and a captured request stops working after ten minutes.

Hash the raw bytes, never a re-serialized `$json.body`: WatchFor's JSON escapes characters such
as `<` and `>`, so a re-encoded body hashes differently.
[`examples/webhook-alert-receiver.json`](examples/webhook-alert-receiver.json) is a ready
workflow; every payload field is described in
[watchfor.io/docs/notifications/webhooks](https://watchfor.io/docs/notifications/webhooks).

## Host agent install

**Host → Create** adds a server to WatchFor and returns its agent token; **Host → Rotate Token**
issues a new one (the old token stops working within a minute). The token is in the node's
output in plain text, shown only this once: WatchFor never stores it.

Install the agent on the server, as root, with the token from the output:

```bash
curl -fsSL https://watchfor.io/agent/install.sh | WATCHFOR_TOKEN=<token> sh -s -- --yes --plain
```

On a terminal, `--token -` makes the installer ask for the token instead, so it stays out of the
shell history. From n8n, hand the token straight to the step that installs the agent (an **SSH**
node, or a provisioning tool such as Ansible) with an expression like `{{ $json.token }}`.

Keep the token out of logs:

- n8n saves node output in the execution log. For a workflow that creates hosts, set
  **Workflow settings → Save successful production executions** to **Do not save**, or limit who
  can open the executions.
- Do not post the output to chat or a ticket; pass only `id` and `name` on.
- Set an **Idempotency Key** (Additional Fields on Create, Options on Rotate Token) when the node
  may run twice. A retried Create with the same key answers with the same host and
  `token: null`, because the token is not stored; call **Rotate Token** if the first response was
  lost.

Host monitoring needs a plan that includes hosts ([Plans and limits](#plans-and-limits)). The
agent, its metrics and its install options: [watchfor.io/agent](https://watchfor.io/agent).

## AI agents

**The WatchFor node as a tool.** The node is `usableAsTool`: attach it to an n8n **AI Agent** as
a tool, choose the operation, and let the model fill fields with `{{ $fromAI(...) }}`. Each
operation carries a description written for the model.
[`examples/is-it-down-agent.json`](examples/is-it-down-agent.json) gives an agent three tools:
Diagnose Target, Get Many monitors and Get Many incidents.

**No install: the MCP Client.** WatchFor runs an MCP server at `https://watchfor.io/api/mcp`.
In n8n, add an **MCP Client Tool** (for an AI Agent) or an **MCP Client** node, choose
`HTTP Streamable`, authentication `Bearer Auth` with your WatchFor API key, and you get
WatchFor's MCP tools (summary, monitors, incidents, diagnostics and more), with nothing to
install. The difference: the WatchFor node gives fixed, reviewable operations with typed
fields; MCP hands the model the whole tool list to choose from.

## Example workflows

Import any file from [`examples/`](examples) with **Workflows → Import from File**, then select
your credentials in each node. The files contain no credentials or IDs.

### Incident command center

[`incident-command-center.json`](examples/incident-command-center.json) takes a critical incident
from the first alert to the post-mortem draft: 24 nodes in seven stages, each marked with a sticky
note on the canvas.

1. **Trigger**: WatchFor Trigger, new critical incident, polled every minute.
2. **Is it everywhere?** Live HTTP checks of the monitor's target from Frankfurt, London and
   N. Virginia, plus a TLS grade and a DNS lookup, collected into one evidence object: where it
   fails, where it still answers, status codes, the response body of a failing check, TLS and DNS.
3. **Did we just deploy?** Commits on the default branch of your repository in the hour before the
   incident, from the GitHub API. When GitHub refuses (a private repository without a credential,
   a wrong token), the run goes on and the evidence says "no deploy info".
4. **Summary**: a Basic LLM Chain writes three to five sentences from the evidence alone; the
   prompt rules out guessing causes, impact or next steps. When the model step is turned off, has
   no credential or fails, a Code node writes the same facts in fixed wording.
5. **Tell people**: a Jira issue with the evidence as a table, then a Slack message with the
   summary, the live check results and links to the incident and the Jira issue.
6. **Escalate if nobody reacts**: 10 minutes later the workflow reads the incident again. Still
   not acknowledged: a message to a second Slack channel.
7. **Close the loop**: when the incident resolves, a reply in the original Slack thread, a comment
   on the Jira issue, and a post-mortem draft in WatchFor with the summary and timeline entries
   for the last commit, the live checks, the alerts and the acknowledgement.

The resolve branch finds the Slack thread and the Jira issue through an n8n data table,
`watchfor_incidents`, which the workflow creates on its first run.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/incident-command-center-evidence-dark.webp">
  <img width="440" src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/incident-command-center-evidence.webp" alt="The Evidence node output for incident 4815 on the Payments API: verdict fails from all 3 regions, HTTP 503 no healthy upstream from Frankfurt, London and N. Virginia, TLS grade A with 54 days left, two DNS answers and the commit a41c9e2 from 14 minutes before the start">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/incident-command-center-slack-dark.webp">
  <img src="https://raw.githubusercontent.com/watchfor-io/n8n-nodes-watchfor/main/docs/images/incident-command-center-slack.webp" alt="The Slack message the workflow posts to #incidents: the summary, the live check results per region, TLS, DNS, the recent commits and links to the WatchFor incident and the Jira issue, with the recovery reply in its thread" width="640">
</picture>

**After import:** select credentials for WatchFor, Slack, Jira and OpenAI (or swap in any other
chat model node), pick the Slack channels (for example `#incidents` and `#incidents-escalation`)
and the Jira project and issue type, and put your repository in the URL of **Commits, last 60
min**; for a private repository set its **Authentication** to your GitHub credential.

- **No LLM:** select **Summarize with AI** and **OpenAI Chat Model** and press <kbd>D</kbd> to
  turn them off. The template summary takes over.
- **Linear or PagerDuty:** swap **Create Jira issue** for Linear → Create Issue, or
  **Escalate in Slack** for PagerDuty → Create Incident.
- **Plan and allowance:** choosing the three regions needs a paid WatchFor plan; post-mortems
  need Starter or above. Each incident spends five live checks (three HTTP, one TLS, one DNS) of
  the hourly allowance.
- The checks are made for HTTP and API monitors. For other monitor types change the list in
  **Plan live checks** (Diagnostic → Get Many shows every check).

Tested in n8n 2.50.7 with the workflow published and both triggers polling a mock of the WatchFor
API that checks every request against the OpenAPI document; Slack, Jira, GitHub and OpenAI
requests went to a local stand-in, never to the real services. Covered: one execution per
incident and none on later polls, two incidents in the same poll, the escalation sent only for the
unacknowledged one, the Wait resuming from the database, a missing GitHub credential, the model
turned off and the model failing (template summary), and the resolve branch replying in the right
thread.

### All examples

| File | What it does |
| --- | --- |
| [`incident-command-center.json`](examples/incident-command-center.json) | New critical incident → live checks from three regions, recent commits, a summary, Jira and Slack → escalation after 10 minutes → on resolve: Slack thread reply, Jira comment, post-mortem draft ([details](#incident-command-center)) |
| [`incident-to-slack-and-jira.json`](examples/incident-to-slack-and-jira.json) | New critical incident → Slack message and a Jira issue; resolution → Slack follow-up |
| [`weekly-sla-report-email.json`](examples/weekly-sla-report-email.json) | Every Monday: 7-day report → HTML table of uptime, incidents and MTTR → email |
| [`bulk-create-monitors-from-sheet.json`](examples/bulk-create-monitors-from-sheet.json) | Rows from Google Sheets (name, type, target, interval, locations, tags) → one monitor per row |
| [`deploy-maintenance-window.json`](examples/deploy-maintenance-window.json) | CI calls a webhook before a deploy → maintenance window for the tagged monitors; a second call ends it and runs a check |
| [`is-it-down-agent.json`](examples/is-it-down-agent.json) | Chat → AI Agent with WatchFor tools answers "is example.com down?" with live checks |
| [`expiry-digest.json`](examples/expiry-digest.json) | Certificate or domain within 30 days of expiry → Slack message |
| [`incident-enrichment.json`](examples/incident-enrichment.json) | New critical incident → HTTP headers, TLS grade and DNS lookup on the monitor's target from the probe fleet → one Slack message with the evidence |
| [`weekly-domain-health-audit.json`](examples/weekly-domain-health-audit.json) | Every Monday: SSL, DNS health, blacklist and email-health checks per domain, one at a time → email listing only the problems |
| [`dns-propagation-check.json`](examples/dns-propagation-check.json) | After a DNS change: ask resolvers in every probe location, re-check every 2 minutes until they agree or 10 attempts pass → Slack |
| [`webhook-alert-receiver.json`](examples/webhook-alert-receiver.json) | WatchFor Webhook channel → signature check → firing and resolved alerts to Slack |

Apart from the incident command center (tested as described above), every example was run in
n8n 2.50.7 against the WatchFor API before release, with notifications swapped for no-op nodes.

<a id="limits-and-errors"></a>

## Plans and limits

The REST API, the MCP server and the 30 live checks are on every WatchFor plan, Free included.
Some operations need a plan feature or spend an allowance:

| Operation | Plan or allowance |
| --- | --- |
| Diagnostic → Run, Diagnose Target | Each check sends real traffic from WatchFor probe IPs and spends that check's hourly allowance; **Diagnostic → Get Many** shows what is left. Picking the location of a check needs a paid plan. |
| Diagnostic → Diagnose Target | Needs a plan that can pick locations. Each underlying check spends its own allowance; a check your plan blocks comes back as `skipped` instead of failing the call. |
| Monitor → Run Check Now | Spends the plan's hourly Run Check Now budget for the monitor (one check per monitor per hour on most plans; `run_now_per_hour` in **Account → Get Plan**). When it is used up the node stops at once and says when the next check is allowed. |
| Incident → Get Post-Mortem, Update Post-Mortem | Post-mortems need Starter or above. Publishing a post-mortem to a status page and deleting it stay in the WatchFor dashboard. |
| Host → Create and the other host operations | A plan that includes hosts (`max_hosts` in **Account → Get Plan**). |
| Monitor → Create | The plan sets the number of monitors, the shortest interval per type and the locations you can use. |

**Account → Get Plan** returns your limits and current usage; the full table is at
[watchfor.io/pricing](https://watchfor.io/pricing).

### Rate limits and errors

- The API allows **60 requests per minute** per API key on every plan. When WatchFor answers
  `429`, the node waits for `Retry-After` (up to 60 seconds) and retries up to three times. For
  runs over hundreds of items, use **Loop Over Items** with a **Wait** node.
- **Maintenance Window → End Now** works on a running window only. A window planned for later,
  switched off or already over is refused (`409`) and left as it is; to cancel a planned window,
  delete it. Set an **Idempotency Key** when the node may run twice (Retry On Fail, a re-run CI
  job): the retry returns the first answer instead of the refusal.
- **Live checks** also have an hourly cap on distinct targets. When an allowance is used up the
  node says so and when it frees up; in loops, check fewer targets per hour or spread them out.
  A check that runs and finds a problem is a normal result with `success: false`; only checks
  that could not run stop the node.
- Errors show WatchFor's own message, for example
  `config.method: Invalid option: expected one of "GET"|"POST"|…`, plus a line on how to fix it.
  With **On Error → Continue**, a failed item outputs `error` and `description` and the workflow
  goes on.

## Node versions

n8n stores the node version in each saved workflow, and a new node always gets the latest one.
A change that could break a saved workflow ships as a new node version, so nothing you built
stops working after an update.

| WatchFor node | Since | What changed |
| --- | --- | --- |
| Version 2 | 0.3.0 | Optional parameters moved into collections, following n8n's guidelines for verified nodes. Create monitor's **Target** is required and hidden for Heartbeat. **Variable → Set** needs a **Value** and has a required **Store As** choice (Secret (Write-Only) or Plain) instead of the **Secret** toggle. |
| Version 1 | 0.1.1 | First release. Saved workflows keep this version and its layout. |

Where the moved parameters are in version 2:

| Operation | Version 1 (top level) | Version 2 |
| --- | --- | --- |
| Incident → Acknowledge, Resolve, Include in Uptime, Mark as Maintenance; Monitor → Pause, Resume, Run Check Now, Bulk Action; Maintenance Window → End Now; Host → Rotate Token | Idempotency Key | Options → Idempotency Key |
| Incident → Exclude From Uptime | Reason, Idempotency Key | Options |
| Incident → Get Stats | Period (default 30 days) | Options → Period (left out: 7 days) |
| Monitor → Get Uptime | Period (default 30 days), Include Response Time Series | Options (Period left out: 24 hours) |
| Monitor → Set Expected Change | Window (Minutes), Note, Idempotency Key | Options (Window left out: 15 minutes) |
| Monitor → Get Checks | Include Location Breakdown | Options |
| Monitor → Get Types | Type | Filters → Type |
| Diagnostic → Run | Location, Options (JSON), Idempotency Key | Options → Location, Check Options (JSON), Idempotency Key |
| Diagnostic → Diagnose Target | Max Locations, Location Names or IDs, Idempotency Key | Options |
| Host → Create | Description, Idempotency Key | Additional Fields |
| Host → Get Metrics | Range | Options → Range |
| Announcement → Update | Update Message | Update Fields → Update Message |
| Third-Party Service → Get Many | Search | Filters → Search |
| Variable → Set | Secret (toggle, on by default) | Store As (required: Secret (Write-Only) or Plain, default Secret) |

To move a saved workflow to version 2, add a new WatchFor node with the same operation, set the
values in their new place and delete the old node. There is no need to do it: version 1 stays
supported. If you let n8n update a saved node from version 1 to version 2, the values of the
parameters in the table above (Period, Idempotency Key, Location, Check Options and the others) do
not carry over to their new place: n8n sets them aside, so enter them again before the workflow
runs.

## Compatibility

- Tested with self-hosted n8n **2.50.7** (Docker).
- Uses node API version 1 and the `n8n-workflow` package n8n provides at runtime.
- The WatchFor node has versions 1 and 2 ([Node versions](#node-versions)); the trigger and the
  credential are at version 1.

## Development

```bash
npm install
npm run lint      # n8n's community node rules (strict mode, n8n Cloud eligible)
npm test          # unit tests, including a check of every request against WatchFor's OpenAPI spec
npm run build
npm run dev       # starts n8n with the node loaded and rebuilds on change (Docker or Podman)
```

- `npm run test:contract` checks every request the node can send against the live
  `https://watchfor.io/openapi.json` (CI runs it on pull requests and weekly).
- `npm run smoke` installs the packed node into a throwaway n8n container and runs read and write
  workflows (`SMOKE_MOCK=1` uses the bundled mock API; see
  [`scripts/smoke/README.md`](scripts/smoke/README.md)).
- `test/mock-server/server.mjs` is an in-memory WatchFor API that checks each request against the
  OpenAPI document.
- [`QUALITY.md`](QUALITY.md) is the quality bar: verification rules, UX and AI-tool rules,
  error cases, the versioning policy and the release checklist.

Releases are published to npm from GitHub Actions with npm provenance
([`publish.yml`](.github/workflows/publish.yml)), started by a version tag. `npm run release`
bumps the version, tags and pushes; it writes commit-based notes to `RELEASES.md`, while
`CHANGELOG.md` stays hand-written.

## Resources

- [WatchFor API docs](https://watchfor.io/docs/api) and the [OpenAPI spec](https://watchfor.io/openapi.json)
- [WatchFor on n8n.io](https://n8n.io/integrations/watchfor/) and
  [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/)
- [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE)
