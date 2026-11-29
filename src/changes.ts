import * as path from 'path'

import { type Change as GitChange, Status as GitStatus } from './api/git'

export type GitSource = 'index' | 'workingTree'

export function getGitSourceFromStatus(status: GitStatus): GitSource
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

export function ensureGitStatusSource(status: GitStatus, toSource: GitSource)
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

export class FileChange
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

export function generateMessage(fileChanges: FileChange[])
{
	const lines = []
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
		if (commonStatus !== undefined && statusToString(commonStatus) !== statusToString(fileChange.status))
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
