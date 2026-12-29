import { inspect } from 'node:util'

import * as vscode from 'vscode'

import { type API as GitAPI, type Change as GitChange, type GitExtension, type Repository as GitRepository, Status as GitStatus } from './api/git'
import { applyMessagePrefix, FileChange, generateMessage } from './changes'
import type { GitSource } from './status'
import { commitOnly, getHead, NothingToCommitError, undoCommit } from './gitCommit'
import { findSingleContaining } from './repositoryPath'
import { popChanges } from './selection'

const output = vscode.window.createOutputChannel('Instant Commit')

function log(message: string, ...details: unknown[])
{
	output.appendLine([message, ...details.map(detail => inspect(detail, { depth: 3 }))].join(' '))
}

// The Git extension tags its resource states with their group type, but does not export the values.
// This relies on an undocumented property, which may change: unknown values fall back to the working tree.
const GIT_RESOURCE_GROUP_TYPE_INDEX = 1

function getGitExtension(): GitAPI | undefined
{
	const vscodeGit = vscode.extensions.getExtension<GitExtension>("vscode.git")
	const gitExtension = vscodeGit?.exports

	const git = gitExtension?.getAPI(1)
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

// Apply the settings to a generated message, and let the user edit its title if asked to.
// Returns undefined when the user cancels.
async function refineMessage(message: string)
{
	const config = vscode.workspace.getConfiguration('instantCommit')
	const prefixed = applyMessagePrefix(message, config.get<string>('messagePrefix', ''))

	if (!config.get<boolean>('confirmMessage', false))
	{
		return prefixed
	}

	const [title, ...rest] = prefixed.split('\n')
	const editedTitle = await vscode.window.showInputBox({
		title: 'Instant Commit',
		prompt: 'Commit message title (Escape to cancel)',
		value: title,
		ignoreFocusOut: true,
		validateInput: value => value.trim() ? undefined : 'The commit message cannot be empty',
	})

	return editedTitle === undefined ? undefined : [editedTitle, ...rest].join('\n')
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

	const commitMessage = await refineMessage(await generateMessageStaged(repository))
	if (commitMessage === undefined)
	{
		return undefined
	}

	await repository.commit(commitMessage)

	return commitMessage
}

async function undo(repository: GitRepository, head: string)
{
	try
	{
		await undoCommit(repository.rootUri.fsPath, head)
		log('Undid the instant commit', head)
		await repository.status()
		vscode.window.showInformationMessage('Instant commit undone. Its changes are staged.')
	}
	catch (error)
	{
		log('Error:', error)
		const message = error instanceof Error ? error.message : String(error)
		vscode.window.showErrorMessage(`Unable to undo the instant commit: ${message}`)
	}
}

async function instantCommit(repository: GitRepository, fileChanges: FileChange[], mode: 'all' | 'only')
{
	log(`File changes to commit (${mode}):`, fileChanges)

	try
	{
		const commitMessage =
			mode === 'all'
				? await instantCommitAll(repository, fileChanges)
				: await commitOnly(repository.rootUri.fsPath, fileChanges, refineMessage)

		if (commitMessage === undefined)
		{
			vscode.window.showInformationMessage(
				mode === 'all'
					? 'Instant commit cancelled. The changes were left staged.'
					: 'Instant commit cancelled.')
			return
		}

		log(`Committed:\n${commitMessage}`)

		if (mode === 'only')
		{
			// The commit ran outside of the Git extension: refresh its view of the repository
			await repository.status().catch(error => log('Unable to refresh the repository status:', error))
		}

		// Not awaited: the notification stays open until the user acts on it or dismisses it
		const head = await getHead(repository.rootUri.fsPath)
		void vscode.window
			.showInformationMessage(`Instant committed: ${commitMessage.split('\n', 1)[0]}`, 'Undo')
			.then(choice => choice === 'Undo' ? undo(repository, head) : undefined)
	}
	catch (error)
	{
		if (error instanceof NothingToCommitError)
		{
			vscode.window.showInformationMessage(error.message)
			return
		}

		log('Error:', error)
		const message = error instanceof Error ? error.message : String(error)
		vscode.window.showErrorMessage(`Instant commit failed: ${message}`)
	}
}

async function instantCommitFiles(repository: GitRepository, resourceUris: vscode.Uri[], sourceHints: (GitSource | undefined)[] = [])
{
	// Refresh the working-tree snapshot before combining it with the staged diff.
	// Otherwise a recently staged rename may also appear as a stale add/delete pair.
	await repository.status()
	const stagedFiles = await repository.diffIndexWithHEAD()
	const changedFiles = getWorkingTreeChanges(repository)

	log(`Staged files (${stagedFiles.length}):`, stagedFiles)
	log(`Changed files (${changedFiles.length}):`, changedFiles)

	const fileChanges: FileChange[] = []
	for (let index = 0; index < resourceUris.length; index++)
	{
		const resourceUri = resourceUris[index]
		const sourceHint = sourceHints[index]

		const fullPath = resourceUri.path
		const changes = popChanges(stagedFiles, changedFiles, fullPath, sourceHint)
		log(`Found ${changes.length} change(s) for ${fullPath}`, changes)
		if (changes.length > 0)
		{
			fileChanges.push(...changes.map(([change, source]) => new FileChange(change, repository.rootUri.path, source)))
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

async function _instantCommitExplorer(_focusedResourceUri: vscode.Uri, resourceUris: vscode.Uri[])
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

		const sourceHints = resourceStates.map(resourceState =>
		{
			const groupType = (resourceState as { resourceGroupType?: number }).resourceGroupType
			return groupType === undefined ? undefined : groupType === GIT_RESOURCE_GROUP_TYPE_INDEX ? 'index' : 'workingTree'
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

	log(`Staged files (${stagedFiles.length}):`, stagedFiles)
	log(`Changed files (${changedFiles.length}):`, changedFiles)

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
			log('Unknown resource group ids:', unknownRessourceGroupIds)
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
				log('Error:', error)
				const message = error instanceof Error ? error.message : String(error)
				vscode.window.showErrorMessage(`Instant commit failed: ${message}`)
			}
		}
}

export function activate(context: vscode.ExtensionContext)
{
	context.subscriptions.push(output)
	log('Extension "instant-commit" is now active')

	const instantCommitExplorer = vscode.commands.registerCommand('instantCommit.explorer', safely(_instantCommitExplorer))
	context.subscriptions.push(instantCommitExplorer)

	const instantCommitStates = vscode.commands.registerCommand('instantCommit.states', safely(_instantCommitStates))
	context.subscriptions.push(instantCommitStates)

	const instantCommitGroups = vscode.commands.registerCommand('instantCommit.groups', safely(_instantCommitGroups))
	context.subscriptions.push(instantCommitGroups)
}
