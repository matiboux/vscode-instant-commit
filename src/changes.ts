import * as path from 'node:path'

import { type Change as GitChange, Status as GitStatus } from './api/git'
import { ensureGitStatusSource, type GitSource, getGitSourceFromStatus, statusToString } from './status'

export class FileChange
{
	path: string
	relativePath: string
	originalRelativePath: string | undefined
	// Old path to commit along with the new one
	renameOriginalRelativePath: string | undefined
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
				typeof status === 'string' && change.status !== GitStatus.INDEX_RENAMED
					? ensureGitStatusSource(change.status, status)
					: change.status
			this.change = change
		}

		this.relativePath = path.relative(rootPath, this.path).replace(/\\/g, '/')

		const originalPath = typeof change === 'string' ? undefined : change.originalUri?.path
		this.originalRelativePath =
			originalPath === undefined
				? undefined
				: path.relative(rootPath, originalPath).replace(/\\/g, '/')
		this.renameOriginalRelativePath =
			typeof change !== 'string'
			&& (change.status === GitStatus.INDEX_RENAMED
				|| change.status === GitStatus.INTENT_TO_RENAME
				|| (change.status === GitStatus.DELETED && change.renameUri?.path === change.uri.path))
			&& this.originalRelativePath !== this.relativePath
				? this.originalRelativePath
				: undefined
	}

	// Old path that still has to be staged: other renames have it removed from the index already
	get unstagedOriginalPath()
	{
		return this.status === GitStatus.INTENT_TO_RENAME ? this.change?.originalUri.path : undefined
	}

	// A staged rename that changes the folder of the file
	get isMove()
	{
		return this.status === GitStatus.INDEX_RENAMED
			&& this.originalRelativePath !== undefined
			&& path.posix.dirname(this.originalRelativePath) !== path.posix.dirname(this.relativePath)
	}

	// A deleted rename removes the old path, not the vanished destination.
	get messageRelativePath()
	{
		return this.status === GitStatus.DELETED && this.renameOriginalRelativePath !== undefined
			? this.renameOriginalRelativePath
			: this.relativePath
	}

	get action()
	{
		return this.isMove ? 'Move' : statusToString(this.status)
	}
}

function findLongestPathPrefix(a: string, b: string)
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

export function generateMessage(fileChanges: FileChange[])
{
	const lines = []
	let commonPath = fileChanges.length >= 1 ? fileChanges[0].messageRelativePath : undefined
	let commonAction = fileChanges.length >= 1 ? fileChanges[0].action : undefined

	for (const fileChange of fileChanges)
	{
		// Update common path
		if (commonPath && commonPath !== fileChange.messageRelativePath)
		{
			commonPath = findLongestPathPrefix(commonPath, fileChange.messageRelativePath)
		}

		// Update common action
		if (commonAction !== undefined && commonAction !== fileChange.action)
		{
			commonAction = undefined
		}

		lines.push(
			fileChange.isMove
				? `Move ${fileChange.originalRelativePath} to ${fileChange.relativePath}`
				: `${fileChange.action} ${fileChange.messageRelativePath}`)
	}

	if (fileChanges.length > 1)
	{
		let summary = `${commonAction ?? 'Update'} ${fileChanges.length} files`

		if (commonPath)
		{
			// Moved files are described by where they went
			summary += commonAction === 'Move' ? ` to ${commonPath}` : ` from ${commonPath}`
		}

		// Prepend summary to lines
		// Add an empty line to separate commit title from commit message
		lines.splice(0, 0, summary, '')
	}

	return lines.join('\n')
}

// Prepend a prefix to the commit title (the first line), e.g. a conventional commit type
export function applyMessagePrefix(message: string, prefix: string)
{
	return prefix ? `${prefix}${message}` : message
}
