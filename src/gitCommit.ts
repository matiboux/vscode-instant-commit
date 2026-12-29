import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { promisify } from 'node:util'

import type { FileChange } from './changes'
import { generateMessage, parseNameStatus } from './message'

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

// Keep command lines below the limit of Windows, the lowest one (32767 characters)
const MAX_PATHS_LENGTH = 30000

export function chunkPaths(paths: string[])
{
	const chunks: string[][] = []
	let length = MAX_PATHS_LENGTH
	for (const filePath of paths)
	{
		// Quotes and a space surround each argument
		length += filePath.length + 3
		if (length > MAX_PATHS_LENGTH)
		{
			chunks.push([])
			length = filePath.length + 3
		}
		chunks[chunks.length - 1].push(filePath)
	}
	return chunks
}

// Run a git command with path arguments, split in chunks to stay below command line limits
async function runGitWithPaths(rootPath: string, args: string[], paths: string[], env: NodeJS.ProcessEnv = {})
{
	for (const chunk of chunkPaths(paths))
	{
		await runGit(rootPath, [...args, '--', ...chunk], env)
	}
}

// What committing the index would change
export async function getStagedChanges(rootPath: string, env: NodeJS.ProcessEnv = {})
{
	return parseNameStatus(await runGit(rootPath, ['diff', '--cached', '--name-status', '-z', '--find-renames'], env))
}

export class NothingToCommitError extends Error
{
	constructor()
	{
		super('Nothing to commit: the selected files have no changes.')
		this.name = 'NothingToCommitError'
	}
}

// Git refuses a partial commit during a merge or a cherry-pick: committing with another
// index would conclude the operation with only part of its changes.
async function ensureNoOperationInProgress(rootPath: string)
{
	for (const [head, operation] of [['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick']])
	{
		const inProgress = await runGit(rootPath, ['rev-parse', '--verify', '-q', head]).then(() => true, () => false)
		if (inProgress)
		{
			throw new Error(`Selected files cannot be committed during a ${operation}. Commit the Staged Changes group to conclude it.`)
		}
	}
}

export async function getHead(rootPath: string)
{
	return (await runGit(rootPath, ['rev-parse', 'HEAD'])).trim()
}

// Undo a commit with a soft reset, keeping its changes staged.
// Refuses to act if HEAD is no longer that commit, or if it has no parent.
export async function undoCommit(rootPath: string, expectedHead: string)
{
	if (await getHead(rootPath) !== expectedHead)
	{
		throw new Error('HEAD has moved since the instant commit, nothing was undone.')
	}

	try
	{
		await runGit(rootPath, ['rev-parse', '--verify', '-q', 'HEAD~1'])
	}
	catch
	{
		throw new Error('The instant commit is the first commit of the repository, it cannot be undone.')
	}

	await runGit(rootPath, ['reset', '--soft', 'HEAD~1'])
}

// Adjust the generated message before committing, or return undefined to cancel
export type MessageRefiner = (message: string) => string | undefined | Promise<string | undefined>

// A selected path that no change was found for may still hold some, but staging it
// blindly fails when it is ignored: keep it only if Git reports something there.
async function withoutUnstageablePaths(rootPath: string, fileChanges: FileChange[])
{
	const kept = await Promise.all(fileChanges.map(async fileChange =>
		fileChange.change !== undefined
		|| (await runGit(rootPath, ['status', '--porcelain', '--', fileChange.relativePath || '.'])).length > 0))
	return fileChanges.filter((_, index) => kept[index])
}

// Commit only the picked files, leaving every other staged change staged.
// Files picked from the index are committed as staged, files picked from
// the working tree are committed as they are on disk.
// This works on a temporary copy of the index, like `git commit --only` does.
export async function commitOnly(rootPath: string, fileChanges: FileChange[], refineMessage: MessageRefiner = message => message)
{
	await ensureNoOperationInProgress(rootPath)

	const pickedPaths = new Set(fileChanges.flatMap(fileChange =>
		fileChange.renameOriginalRelativePath !== undefined
			? [fileChange.relativePath, fileChange.renameOriginalRelativePath]
			: [fileChange.relativePath]))
	const workingTreePaths =
		(await withoutUnstageablePaths(rootPath, fileChanges))
			.filter(fileChange => fileChange.source === 'workingTree')
			.flatMap(fileChange =>
				fileChange.unstagedOriginalPath !== undefined && fileChange.renameOriginalRelativePath !== undefined
					? [fileChange.renameOriginalRelativePath, fileChange.relativePath]
					: [fileChange.relativePath])

	const indexPath = path.resolve(
		rootPath,
		(await runGit(rootPath, ['rev-parse', '--git-path', 'index'])).trim())
	const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'instant-commit-'))
	const tempIndexPath = path.join(tempDir, 'index')
	const env = { GIT_INDEX_FILE: tempIndexPath }

	try
	{
		try
		{
			const indexStat = await fs.stat(indexPath)
			await fs.copyFile(indexPath, tempIndexPath)
			// Git uses the index mtime to identify racily clean entries. Keep
			// the original timestamp (rounded down so precision loss cannot
			// make a racy entry look older than the index).
			await fs.utimes(tempIndexPath, indexStat.atime, Math.floor(indexStat.mtimeMs / 1000))
		}
		catch (error)
		{
			// No index file yet (fresh repository): start from an empty one
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
			{
				throw error
			}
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

		// Picked files without any change (or folders without any change inside)
		// would make `git commit` fail: say so before asking for a message.
		const stagedChanges = await getStagedChanges(rootPath, env)
		if (stagedChanges.length === 0)
		{
			throw new NothingToCommitError()
		}

		const commitMessage = await refineMessage(generateMessage(stagedChanges))
		if (commitMessage === undefined)
		{
			return undefined
		}

		// A file, as a message listing many files would not fit on the command line
		const messagePath = path.join(tempDir, 'message')
		await fs.writeFile(messagePath, commitMessage)
		await runGit(rootPath, ['commit', '-q', '-F', messagePath], env)

		// Bring the real index up to date with what has just been committed
		await runGitWithPaths(rootPath, ['add', '-A'], workingTreePaths)

		return commitMessage
	}
	finally
	{
		await fs.rm(tempDir, { recursive: true, force: true })
	}
}
