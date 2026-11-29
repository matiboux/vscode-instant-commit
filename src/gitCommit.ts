import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { promisify } from 'util'

import { type FileChange, generateMessage } from './changes'

const execFileAsync = promisify(execFile)

export async function runGit(rootPath: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string>
{
	const { stdout } = await execFileAsync('git', args, {
		cwd: rootPath,
		env: { ...process.env, GIT_LITERAL_PATHSPECS: '1', ...env },
		maxBuffer: 64 * 1024 * 1024,
	})
	return stdout
}

// Run a git command with path arguments, split in chunks to stay below command line limits
async function runGitWithPaths(rootPath: string, args: string[], paths: string[], env: NodeJS.ProcessEnv = {})
{
	for (let i = 0; i < paths.length; i += 200)
	{
		await runGit(rootPath, [...args, '--', ...paths.slice(i, i + 200)], env)
	}
}

// Commit only the picked files, leaving every other staged change staged.
// Files picked from the index are committed as staged, files picked from
// the working tree are committed as they are on disk.
// This works on a temporary copy of the index, like `git commit --only` does.
export async function commitOnly(rootPath: string, fileChanges: FileChange[])
{
	const pickedPaths = new Set(fileChanges.map(fileChange => fileChange.relativePath))
	const workingTreePaths =
		fileChanges
			.filter(fileChange => fileChange.source === 'workingTree')
			.map(fileChange => fileChange.relativePath)

	const indexPath = path.resolve(
		rootPath,
		(await runGit(rootPath, ['rev-parse', '--git-path', 'index'])).trim())
	const tempIndexPath = path.join(
		fs.mkdtempSync(path.join(os.tmpdir(), 'instant-commit-')), 'index')
	const env = { GIT_INDEX_FILE: tempIndexPath }

	try
	{
		if (fs.existsSync(indexPath))
		{
			fs.copyFileSync(indexPath, tempIndexPath)
		}

		// Unstage every other staged file, in the temporary index only
		const stagedPaths =
			(await runGit(rootPath, ['diff', '--cached', '--name-only', '--no-renames', '-z']))
				.split('\0')
				.filter(stagedPath => stagedPath.length > 0)
		const otherPaths = stagedPaths.filter(stagedPath => !pickedPaths.has(stagedPath))
		await runGitWithPaths(rootPath, ['reset', '-q', 'HEAD'], otherPaths, env)

		// Stage the picked working tree changes, in the temporary index only
		await runGitWithPaths(rootPath, ['add', '-A'], workingTreePaths, env)

		const commitMessage = generateMessage(fileChanges)
		console.log(`New message:\n${commitMessage}`)

		await runGit(rootPath, ['commit', '-q', '-m', commitMessage], env)

		// Bring the real index up to date with what has just been committed
		await runGitWithPaths(rootPath, ['add', '-A'], workingTreePaths)

		return commitMessage
	}
	finally
	{
		fs.rmSync(path.dirname(tempIndexPath), { recursive: true, force: true })
	}
}
