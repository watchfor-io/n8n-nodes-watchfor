import type { INodeProperties, INodeTypeDescription } from 'n8n-workflow';
import { NodeHelpers } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { WatchFor } from '../nodes/WatchFor/WatchFor.node';
import bulk from '../examples/bulk-create-monitors-from-sheet.json';
import deploy from '../examples/deploy-maintenance-window.json';
import propagation from '../examples/dns-propagation-check.json';
import expiry from '../examples/expiry-digest.json';
import commandCenter from '../examples/incident-command-center.json';
import incidentToSlack from '../examples/incident-to-slack-and-jira.json';
import enrichment from '../examples/incident-enrichment.json';
import agent from '../examples/is-it-down-agent.json';
import receiver from '../examples/webhook-alert-receiver.json';
import audit from '../examples/weekly-domain-health-audit.json';
import weekly from '../examples/weekly-sla-report-email.json';

// The example workflows are documentation users import. They must keep matching the node:
// every WatchFor node uses a resource and operation that exists, connections point at real
// nodes, and no file carries credentials.
type Workflow = { name: string; nodes: Array<{ name: string; type: string; typeVersion: number; parameters: Record<string, unknown>; credentials?: unknown }>; connections: Record<string, Record<string, Array<Array<{ node: string }>>>> };
const examples = { bulk, deploy, propagation, expiry, commandCenter, incidentToSlack, enrichment, agent, receiver, audit, weekly } as unknown as Record<string, Workflow>;

const description = new WatchFor().description as INodeTypeDescription;
const properties = description.properties as INodeProperties[];
// The AI Agent tool variant n8n derives from usableAsTool adds these two parameters.
const TOOL_PARAMETERS = new Set(['descriptionType', 'toolDescription']);
const operations = new Set<string>();
for (const prop of properties.filter((p) => p.name === 'operation')) {
	const resource = (prop.displayOptions?.show?.resource as string[])[0];
	for (const option of (prop.options ?? []) as Array<{ value: string }>) operations.add(`${resource}.${option.value}`);
}

describe.each(Object.entries(examples))('example %s', (_name, workflow) => {
	it('uses only existing WatchFor operations', () => {
		for (const node of workflow.nodes) {
			if (node.type === 'n8n-nodes-watchfor.watchFor' || node.type === 'n8n-nodes-watchfor.watchForTool') {
				const key = `${String(node.parameters.resource)}.${String(node.parameters.operation)}`;
				expect(operations.has(key), `${node.name}: ${key}`).toBe(true);
			}
		}
	});

	it('uses the current node version and only parameters that version shows', () => {
		for (const node of workflow.nodes) {
			if (node.type !== 'n8n-nodes-watchfor.watchFor' && node.type !== 'n8n-nodes-watchfor.watchForTool') continue;
			expect(node.typeVersion, node.name).toBe(description.defaultVersion);
			const instance = { id: node.name, name: node.name, type: node.type, typeVersion: node.typeVersion, position: [0, 0] as [number, number], parameters: node.parameters };
			const shown = new Set(
				properties
					.filter((p) => NodeHelpers.displayParameter(node.parameters as never, p, instance, description))
					.map((p) => p.name),
			);
			for (const name of Object.keys(node.parameters)) {
				if (TOOL_PARAMETERS.has(name)) continue;
				expect(shown.has(name), `${node.name}: "${name}" is not a parameter of version ${node.typeVersion}`).toBe(true);
			}
		}
	});

	it('connects only nodes that exist', () => {
		const names = new Set(workflow.nodes.map((node) => node.name));
		for (const [source, outputs] of Object.entries(workflow.connections)) {
			expect(names.has(source), source).toBe(true);
			for (const branch of Object.values(outputs).flat()) {
				for (const link of branch) expect(names.has(link.node), link.node).toBe(true);
			}
		}
	});

	it('contains no credentials', () => {
		expect(JSON.stringify(workflow)).not.toMatch(/"credentials"|wf_live_[A-Za-z0-9]{8,}/);
	});
});

describe('example incident-command-center', () => {
	const workflow = commandCenter as unknown as Workflow;
	const byName = Object.fromEntries(workflow.nodes.map((node) => [node.name, node]));

	it('escalates after 10 minutes', () => {
		expect(byName['Wait 10 minutes'].parameters).toMatchObject({ amount: 10, unit: 'minutes' });
	});

	it('leaves the Slack channels, the Jira project and the issue type for the user to pick', () => {
		const slack = workflow.nodes.filter((node) => node.type === 'n8n-nodes-base.slack');
		expect(slack.length).toBe(3);
		for (const node of slack) expect((node.parameters.channelId as { value: string }).value, node.name).toBe('');
		for (const field of ['project', 'issueType']) {
			expect((byName['Create Jira issue'].parameters[field] as { value: string }).value, field).toBe('');
		}
	});
});
