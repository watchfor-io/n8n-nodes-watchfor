# Live smoke test

Runs the packed node inside a throwaway n8n container, installed the way a manual community-node
install does it (`npm install <tarball>` in `~/.n8n/nodes`), and executes two workflows with
`n8n execute`. Needs Docker or Podman and Node.js.

```bash
# every operation against the bundled, spec-checking mock API (no account needed)
SMOKE_MOCK=1 npm run smoke

# read operations against a real organization
WATCHFOR_API_KEY=wf_live_... npm run smoke

# also create, update and delete test objects (tagged n8n-smoke, removed at the end)
WATCHFOR_API_KEY=wf_live_... SMOKE_WRITES=1 npm run smoke

# another API address, e.g. a staging environment
WATCHFOR_API_KEY=... WATCHFOR_BASE_URL=https://<your-staging-host>/api/v1 SMOKE_WRITES=1 npm run smoke
```

The container listens on 127.0.0.1 only and is removed when the script ends; the
`n8n-watchfor-smoke-data` volume stays for inspection (`podman volume rm n8n-watchfor-smoke-data`
to clean up). Use a key of a test organization: write runs create a paused monitor, a contact
group, an alert rule, a maintenance window in 2030 and one that starts now and is ended at once
with End Now (it covers only the paused smoke monitor), and delete them again.

What the script does not cover and still needs a person: opening the node forms in the editor
(light and dark), the trigger over several polls, and the AI Agent tool path. The steps used for
the first release are in the pull request that introduced this file.
