import * as path from 'node:path'

import type { Change as GitChange, Status as GitStatus } from './api/git'
import { ensureGitStatusSource, type GitSource, getGitSourceFromStatus, statusToString } from './status'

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
	let commonPath = fileChanges.length >= 1 ? fileChanges[0].relativePath : undefined
	let commonStatus = fileChanges.length >= 1 ? fileChanges[0].status : undefined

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

// Prepend a prefix to the commit title (the first line), e.g. a conventional commit type
export function applyMessagePrefix(message: string, prefix: string)
{
	return prefix ? `${prefix}${message}` : message
}
