// Turns `n8n execute --rawOutput` into one line per node. Exit code 1 when a step failed.
import { readFileSync } from 'node:fs';

const raw = readFileSync(process.argv[2], 'utf8');
const execution = JSON.parse(raw.slice(raw.indexOf('{')));
const runData = execution.data.resultData.runData;
let failed = 0;
for (const [name, runs] of Object.entries(runData)) {
	if (name === 'Start') continue;
	const run = runs[0];
	const items = run.data?.main?.[0] ?? [];
	const first = items[0]?.json ?? {};
	const problem = run.error?.message ?? (first.error ? `${first.error} ${first.description ?? ''}` : '');
	if (problem) failed++;
	console.log(`${problem ? 'FAIL' : 'PASS'}  ${name.padEnd(30)} ${problem ? problem.slice(0, 160) : `${items.length} item(s)`}`);
}
console.log(failed ? `${failed} step(s) failed` : 'all steps passed');
process.exit(failed ? 1 : 0);
