import * as cp from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

function git(cwd: string, ...args: string[]): void {
	cp.execFileSync('git', args, { cwd, stdio: 'pipe' });
}

async function main(): Promise<void> {
	const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'md-preview-diff-'));
	try {
		git(repo, 'init', '-q');
		git(repo, 'config', 'user.email', 'test@example.com');
		git(repo, 'config', 'user.name', 'Test');
		git(repo, 'config', 'commit.gpgsign', 'false');
		fs.writeFileSync(path.join(repo, 'doc.md'), '# Title\n\nOld wording.\n\nUnchanged.\n\nDeleted paragraph.\n\nEnd.\n');
		git(repo, 'add', 'doc.md');
		git(repo, 'commit', '-q', '-m', 'initial');
		fs.writeFileSync(path.join(repo, 'doc.md'), '# Title\n\nNew wording.\n\nUnchanged.\n\nEnd.\n\nAdded paragraph.\n');

		await runTests({
			extensionDevelopmentPath: path.resolve(__dirname, '../../..'),
			extensionTestsPath: path.resolve(__dirname, './suite'),
			launchArgs: [repo, '--disable-extensions', '--disable-workspace-trust'],
			extensionTestsEnv: { MD_PREVIEW_DIFF_REPO: repo },
		});
	} finally {
		fs.rmSync(repo, { recursive: true, force: true });
	}
}

main().catch(err => {
	console.error(err);
	process.exit(1);
});
