import * as vscode from 'vscode'

import { type API as GitAPI, type Change as GitChange, type GitExtension, type Repository as GitRepository, Status as GitStatus } from './api/git'
import { FileChange, generateMessage } from './changes'
import type { GitSource } from './status'
import { commitOnly } from './gitCommit'
import { findSingleContaining } from './repositoryPath'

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

function getGitRepository(resourceUris: vscode.Uri[]): GitRepository | undefined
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

	const result = findSingleContaining(git.repositories, repository => repository.rootUri.fsPath, resourceUris.map(resourceUri => resourceUri.fsPath))
	switch (result?.kind)
	{
		case undefined:
			return git.repositories[0]
		case 'found':
			return result.item
		case 'mixed':
			vscode.window.showErrorMessage('Selected files belong to different Git repositories. Please select files from a single repository.')
			return
		case 'unmatched':
			vscode.window.showErrorMessage(`Not in a Git repository: ${result.filePath}`)
			return
	}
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

async function instantCommit(repository: GitRepository, fileChanges: FileChange[], mode: 'all' | 'only')
{
	console.log(`File changes to commit (${mode}):`, fileChanges)

	try
	{
		const commitMessage =
			mode === 'all'
				? await instantCommitAll(repository, fileChanges)
				: await commitOnly(repository.rootUri.fsPath, fileChanges)

		vscode.window.showInformationMessage(`Instant committed: ${commitMessage.split('\n', 1)[0]}`)

		if (mode === 'only')
		{
			// The commit ran outside of the Git extension: refresh its view of the repository
			await repository.status().catch(error => console.error('Unable to refresh the repository status:', error))
		}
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

	await instantCommit(repository, fileChanges, 'only')
}

async function _instantCommitExplorer(focusedResourceUri: vscode.Uri, resourceUris: vscode.Uri[])
{
	const repository = getGitRepository(resourceUris)
	if (!repository)
	{
		return
	}

	// instantCommitFiles(repository, [focusedResourceUri, ...resourceUris])
	await instantCommitFiles(repository, resourceUris)
}

async function _instantCommitStates(...resourceStates: vscode.SourceControlResourceState[])
{
	const repository = getGitRepository(resourceStates.map(resourceState => resourceState.resourceUri))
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

	await instantCommitFiles(
		repository,
		resourceStates.map(resourceState => resourceState.resourceUri),
		sourceHints as (GitSource | undefined)[])
}

async function _instantCommitGroups(...resourceGroups: vscode.SourceControlResourceGroup[])
{
	const repository = getGitRepository(resourceGroups.flatMap(resourceGroup => resourceGroup.resourceStates.map(resourceState => resourceState.resourceUri)))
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

	await instantCommit(repository, fileChanges, 'all')
}

// Commands are not awaited by VS Code: report unexpected errors instead of leaving them unhandled
function safely<Args extends unknown[]>(command: (...args: Args) => Promise<void>)
{
	return async (...args: Args) =>
		{
			try
			{
				await command(...args)
			}
			catch (error)
			{
				console.error(error)
				const message = error instanceof Error ? error.message : String(error)
				vscode.window.showErrorMessage(`Instant commit failed: ${message}`)
			}
		}
}

export function activate(context: vscode.ExtensionContext)
{
	console.log('Extension "instant-commit" is now active')

	const instantCommitExplorer = vscode.commands.registerCommand('extension.instantCommitExplorer', safely(_instantCommitExplorer))
	context.subscriptions.push(instantCommitExplorer)

	const instantCommitStates = vscode.commands.registerCommand('extension.instantCommitStates', safely(_instantCommitStates))
	context.subscriptions.push(instantCommitStates)

	const instantCommitGroups = vscode.commands.registerCommand('extension.instantCommitGroups', safely(_instantCommitGroups))
	context.subscriptions.push(instantCommitGroups)
}
