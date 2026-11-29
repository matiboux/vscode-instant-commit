import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { promisify } from 'util'
import * as vscode from 'vscode'

import { API as GitAPI, Change as GitChange, GitExtension, Repository as GitRepository, Status as GitStatus } from './api/git'

type GitSource = 'index' | 'workingTree'

function getGitExtension(): GitAPI | undefined
{
	const vscodeGit = vscode.extensions.getExtension<GitExtension>("vscode.git")
	const gitExtension = vscodeGit && vscodeGit.exports

	const git = gitExtension && gitExtension.getAPI(1)
	if (!git)
	{
		vscode.window.showErrorMessage('Unable to load Git Extension.')
		return
	}

	return git
}

function getGitRepository(resourceUri?: vscode.Uri): GitRepository | undefined
{
	const git = getGitExtension()
	if (!git)
	{
		return
	}

	if (git.repositories.length <= 0)
	{
		vscode.window.showErrorMessage('No Git repository found.')
		return
	}

	if (!resourceUri)
	{
		return git.repositories[0]
	}

	return git.repositories.find(repository =>
		resourceUri.fsPath.startsWith(repository.rootUri.fsPath))
}

function getGitSourceFromStatus(status: GitStatus): GitSource
{
	switch (status)
	{
		case GitStatus.INDEX_MODIFIED:
		case GitStatus.INDEX_ADDED:
		case GitStatus.INDEX_DELETED:
		case GitStatus.INDEX_RENAMED:
		case GitStatus.INDEX_COPIED:
			return 'index'
	}

	return 'workingTree'
}

function ensureGitStatusSource(status: GitStatus, toSource: GitSource)
{
	if (toSource === 'index')
	{
		switch (status)
		{
			case GitStatus.MODIFIED:
				return GitStatus.INDEX_MODIFIED
			case GitStatus.UNTRACKED:
				return GitStatus.INDEX_ADDED
			case GitStatus.DELETED:
				return GitStatus.INDEX_DELETED
		}
	}
	else if (toSource === 'workingTree')
	{
		switch (status)
		{
			case GitStatus.INDEX_MODIFIED:
				return GitStatus.MODIFIED
			case GitStatus.INDEX_ADDED:
				return GitStatus.UNTRACKED
			case GitStatus.INDEX_DELETED:
				return GitStatus.DELETED
			case GitStatus.INDEX_RENAMED:
				return GitStatus.MODIFIED
			case GitStatus.INDEX_COPIED:
				return GitStatus.MODIFIED
		}
	}

	return status
}

class FileChange
{
	path: string
	relativePath: string
	status: GitStatus | undefined
	change: GitChange | undefined
	source: GitSource

	constructor(change: GitChange, rootPath: string, source: GitSource)
	constructor(path: string, rootPath: string, status?: GitStatus)
	constructor(change: string | GitChange, rootPath: string, status?: GitStatus | GitSource)
	{
		if (typeof change === 'string')
		{
			this.path = change
			this.status = typeof status === 'number' ? status : undefined
			this.source = 'workingTree'
		}
		else
		{
			this.path = change.uri.path
			this.source = typeof status === 'string' ? status : getGitSourceFromStatus(change.status)
			this.status =
				typeof status === 'string'
					? ensureGitStatusSource(change.status, status)
					: change.status
			this.change = change
		}

		this.relativePath = path.relative(rootPath, this.path).replace(/\\/g, '/')
	}
}

function generateMessage(fileChanges: FileChange[])
{
	let lines = []
	let commonPath = fileChanges.length >= 1 ? fileChanges[0].relativePath : undefined
	let commonStatus = fileChanges.length >= 1 ? fileChanges[0].status : undefined

	const findLongestPathPrefix = (a: string, b: string) =>
		{
			while (a.length > 0 && b.length > 0)
			{
				if (a === './' || b === './')
				{
					return undefined
				}

				if (a === b)
				{
					return a
				}

				if (a.length > b.length)
				{
					a = `${path.dirname(a)}/`
				}
				else // b.length > a.length
				{
					b = `${path.dirname(b)}/`
				}
			}

			return undefined
		}

	const statusToString = (status: GitStatus | undefined) =>
		{
			switch (status)
			{
				case GitStatus.INDEX_ADDED:
				case GitStatus.UNTRACKED:
					return 'Add'
				case GitStatus.INDEX_DELETED:
				case GitStatus.DELETED:
					return 'Delete'
				case GitStatus.INDEX_RENAMED:
					return 'Rename'
				case GitStatus.INDEX_COPIED:
					return 'Copy'
				default:
					return 'Update'
			}
		}

	for (const fileChange of fileChanges)
	{
		// Update common path
		if (commonPath && commonPath !== fileChange.path)
		{
			commonPath = findLongestPathPrefix(commonPath, fileChange.relativePath)
		}

		// Update common letter
		if (commonStatus && commonStatus !== fileChange.status)
		{
			commonStatus = undefined
		}

		lines.push(`${statusToString(fileChange.status)} ${fileChange.relativePath}`)
	}

	if (fileChanges.length > 1)
	{
		let summary = `${statusToString(commonStatus)} ${fileChanges.length} files`

		if (commonPath)
		{
			summary += ` from ${commonPath}`
		}

		// Prepend summary to lines
		// Add an empty line to separate commit title from commit message
		lines.splice(0, 0, summary, '')
	}

	return lines.join('\n')
}

function getWorkingTreeChanges(repository: GitRepository): GitChange[]
{
	const state = repository.state as GitRepository['state'] & { untrackedChanges?: GitChange[] }
	const changes = [...state.workingTreeChanges]
	for (const untracked of state.untrackedChanges ?? [])
	{
		if (!changes.some(change => change.uri.path === untracked.uri.path))
		{
			changes.push(untracked)
		}
	}
	return changes
}

async function generateMessageStaged(repository: GitRepository)
{
	const fileChanges =
		(await repository.diffIndexWithHEAD())
			.map(change => new FileChange(change, repository.rootUri.path, 'index'))

	return generateMessage(fileChanges)
}

const execFileAsync = promisify(execFile)

async function runGit(repository: GitRepository, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string>
{
	const { stdout } = await execFileAsync('git', args, {
		cwd: repository.rootUri.fsPath,
		env: { ...process.env, GIT_LITERAL_PATHSPECS: '1', ...env },
		maxBuffer: 64 * 1024 * 1024,
	})
	return stdout
}

// Run a git command with path arguments, split in chunks to stay below command line limits
async function runGitWithPaths(repository: GitRepository, args: string[], paths: string[], env: NodeJS.ProcessEnv = {})
{
	for (let i = 0; i < paths.length; i += 200)
	{
		await runGit(repository, [...args, '--', ...paths.slice(i, i + 200)], env)
	}
}

// Commit everything that is staged, after staging the working tree changes that were picked.
// Changes picked from the index are already staged: do not re-add them,
// or unstaged modifications of the same files would be committed too.
async function instantCommitAll(repository: GitRepository, fileChanges: FileChange[])
{
	const fileChangesPaths =
		fileChanges
			.filter(fileChange => fileChange.source === 'workingTree')
			.filter(fileChange => fileChange.status !== GitStatus.INDEX_DELETED)
			.map(fileChange => fileChange.path)

	if (fileChangesPaths.length > 0)
	{
		await repository.add(fileChangesPaths)
	}

	const commitMessage = await generateMessageStaged(repository)
	console.log(`New message:\n${commitMessage}`)

	await repository.commit(commitMessage)

	return commitMessage
}

// Commit only the picked files, leaving every other staged change staged.
// Files picked from the index are committed as staged, files picked from
// the working tree are committed as they are on disk.
// This works on a temporary copy of the index, like `git commit --only` does.
async function instantCommitOnly(repository: GitRepository, fileChanges: FileChange[])
{
	const pickedPaths = new Set(fileChanges.map(fileChange => fileChange.relativePath))
	const workingTreePaths =
		fileChanges
			.filter(fileChange => fileChange.source === 'workingTree')
			.map(fileChange => fileChange.relativePath)

	const indexPath = path.resolve(
		repository.rootUri.fsPath,
		(await runGit(repository, ['rev-parse', '--git-path', 'index'])).trim())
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
			(await runGit(repository, ['diff', '--cached', '--name-only', '--no-renames', '-z']))
				.split('\0')
				.filter(stagedPath => stagedPath.length > 0)
		const otherPaths = stagedPaths.filter(stagedPath => !pickedPaths.has(stagedPath))
		await runGitWithPaths(repository, ['reset', '-q', 'HEAD'], otherPaths, env)

		// Stage the picked working tree changes, in the temporary index only
		await runGitWithPaths(repository, ['add', '-A'], workingTreePaths, env)

		const commitMessage = generateMessage(fileChanges)
		console.log(`New message:\n${commitMessage}`)

		await runGit(repository, ['commit', '-q', '-m', commitMessage], env)

		// Bring the real index up to date with what has just been committed
		await runGitWithPaths(repository, ['add', '-A'], workingTreePaths)

		return commitMessage
	}
	finally
	{
		fs.rmSync(path.dirname(tempIndexPath), { recursive: true, force: true })
	}
}

async function instantCommit(repository: GitRepository, fileChanges: FileChange[], mode: 'all' | 'only')
{
	console.log(`File changes to commit (${mode}):`, fileChanges)

	try
	{
		const commitMessage =
			mode === 'all'
				? await instantCommitAll(repository, fileChanges)
				: await instantCommitOnly(repository, fileChanges)

		vscode.window.showInformationMessage(`Instant committed: ${commitMessage.split('\n', 1)[0]}`)
	}
	catch (error)
	{
		console.error(error)
		const message = error instanceof Error ? error.message : String(error)
		vscode.window.showErrorMessage(`Instant commit failed: ${message}`)
	}
}

async function instantCommitFiles(repository: GitRepository, resourceUris: vscode.Uri[], sourceHints: (GitSource | undefined)[] = [])
{
	const stagedFiles = await repository.diffIndexWithHEAD()
	const changedFiles = getWorkingTreeChanges(repository)

	console.log(`Staged files (${stagedFiles.length}):`, stagedFiles)
	console.log(`Changed files (${changedFiles.length}):`, changedFiles)

	const fileChanges: FileChange[] = []
	for (let index = 0; index < resourceUris.length; index++)
	{
		const resourceUri = resourceUris[index]
		const sourceHint = sourceHints[index]

		const popFrom = (changes: GitChange[], path: string) =>
			{
				const i = changes.findIndex(change => change.uri.path === path)
				return i >= 0 ? changes.splice(i, 1)[0] : undefined
			}

		const popChange = (path: string): [GitChange, GitSource] | undefined =>
			{
				if (sourceHint === 'index')
				{
					// Selected in the staged group: commit what is staged, nothing more
					const staged = popFrom(stagedFiles, path)
					if (staged)
					{
						return [staged, 'index']
					}

					const changed = popFrom(changedFiles, path)
					return changed ? [changed, 'workingTree'] : undefined
				}

				// Selected in the changes group or the explorer: commit the whole file
				// from the working tree, which also covers its staged part.
				const changed = popFrom(changedFiles, path)
				if (changed)
				{
					popFrom(stagedFiles, path)
					return [changed, 'workingTree']
				}

				const staged = popFrom(stagedFiles, path)
				return staged ? [staged, 'index'] : undefined
			}

		const fullPath = resourceUri.path
		const change = popChange(fullPath)
		console.log(`Found change for ${fullPath}`, change)
		if (change)
		{
			fileChanges.push(new FileChange(change[0], repository.rootUri.path, change[1]))
		}
		else
		{
			fileChanges.push(new FileChange(fullPath, repository.rootUri.path))
		}
	}

	if (fileChanges.length <= 0)
	{
		vscode.window.showErrorMessage('Please select one or more files to instant commit.')
		return
	}

	instantCommit(repository, fileChanges, 'only')
}

async function _instantCommitExplorer(focusedResourceUri: vscode.Uri, resourceUris: vscode.Uri[])
{
	// Todo: Support multiple repositories
	const repository = getGitRepository(resourceUris[0])
	if (!repository)
	{
		return
	}

	// instantCommitFiles(repository, [focusedResourceUri, ...resourceUris])
	instantCommitFiles(repository, resourceUris)
}

async function _instantCommitStates(...resourceStates: vscode.SourceControlResourceState[])
{
	// Todo: Support multiple repositories
	const repository = getGitRepository(resourceStates[0]?.resourceUri)
	if (!repository)
	{
		return
	}

	// The git extension tags its resource states with their group type (1 = index)
	const sourceHints = resourceStates.map(resourceState =>
		{
			const groupType = (resourceState as { resourceGroupType?: number }).resourceGroupType
			return groupType === undefined ? undefined : groupType === 1 ? 'index' : 'workingTree'
		})

	instantCommitFiles(
		repository,
		resourceStates.map(resourceState => resourceState.resourceUri),
		sourceHints as (GitSource | undefined)[])
}

async function _instantCommitGroups(...resourceGroups: vscode.SourceControlResourceGroup[])
{
	// Todo: Support multiple repositories
	const repository = getGitRepository(resourceGroups[0]?.resourceStates[0]?.resourceUri)
	if (!repository)
	{
		return
	}

	const stagedFiles = await repository.diffIndexWithHEAD()
	const changedFiles = getWorkingTreeChanges(repository)

	console.log(`Staged files (${stagedFiles.length}):`, stagedFiles)
	console.log(`Changed files (${changedFiles.length}):`, changedFiles)

	const unknownRessourceGroupIds: string[] = []

	const fileChanges: FileChange[] = []
	for (const resourceGroup of resourceGroups)
	{
		if (resourceGroup.id === 'index')
		{
			fileChanges.push(...stagedFiles.map(stagedFile => new FileChange(stagedFile, repository.rootUri.path, 'index')))
			stagedFiles.splice(0, stagedFiles.length)
		}
		else if (resourceGroup.id === 'workingTree')
		{
			fileChanges.push(...changedFiles.map(changedFile => new FileChange(changedFile, repository.rootUri.path, 'workingTree')))
			changedFiles.splice(0, changedFiles.length)
		}
		else
		{
			// Unknown resource group id
			unknownRessourceGroupIds.push(resourceGroup.id)
		}
	}

	if (fileChanges.length <= 0)
	{
		if (unknownRessourceGroupIds.length > 0)
		{
			console.log('Unknown resource group ids:', unknownRessourceGroupIds)
			vscode.window.showErrorMessage(`Unknown resource group ids: '${unknownRessourceGroupIds.join('\', \'')}'`)
			return
		}

		vscode.window.showErrorMessage('Nothing to instant commit.')
		return
	}

	instantCommit(repository, fileChanges, 'all')
}

export function activate(context: vscode.ExtensionContext)
{
	console.log('Extension "instant-commit" is now active')

	const instantCommitExplorer = vscode.commands.registerCommand('extension.instantCommitExplorer', _instantCommitExplorer)
	context.subscriptions.push(instantCommitExplorer)

	const instantCommitStates = vscode.commands.registerCommand('extension.instantCommitStates', _instantCommitStates)
	context.subscriptions.push(instantCommitStates)

	const instantCommitGroups = vscode.commands.registerCommand('extension.instantCommitGroups', _instantCommitGroups)
	context.subscriptions.push(instantCommitGroups)
}
