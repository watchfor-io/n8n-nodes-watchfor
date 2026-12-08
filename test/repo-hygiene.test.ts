import { describe, expect, it } from 'vitest';
import autoChangelogRaw from '../.auto-changelog?raw';
import ci from '../.github/workflows/ci.yml?raw';
import contract from '../.github/workflows/contract.yml?raw';
import publish from '../.github/workflows/publish.yml?raw';

// Release plumbing that is easy to regress without noticing.
describe('release and CI hygiene', () => {
	it.each([
		['ci.yml', ci],
		['contract.yml', contract],
		['publish.yml', publish],
	])('%s pins every action to a commit SHA', (_name, text) => {
		const uses = (text as string).split('\n').filter((line) => line.trim().startsWith('- uses:') || line.trim().startsWith('uses:'));
		expect(uses.length).toBeGreaterThan(0);
		for (const line of uses) expect(line, line).toMatch(/@[0-9a-f]{40}\b/);
	});

	it('publish.yml stops when the tag and the package.json version differ, before publishing', () => {
		const text = publish as string;
		const guard = text.indexOf('$GITHUB_REF_NAME" != "$version"');
		expect(guard).toBeGreaterThan(0);
		expect(guard).toBeLessThan(text.lastIndexOf('npm run release'));
	});

	it('publish.yml installs an exact npm version', () => {
		expect(publish as string).toMatch(/npm install -g npm@\d+\.\d+\.\d+\b/);
	});

	it('n8n-node release writes generated notes to RELEASES.md, never over the hand-written CHANGELOG.md', () => {
		expect(JSON.parse(autoChangelogRaw as string).output).toBe('RELEASES.md');
	});
});
