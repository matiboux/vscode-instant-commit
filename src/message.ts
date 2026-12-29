// Commit messages describe what Git is about to commit, not what was selected:
// a moved file may be two rows to select (deleted and untracked) but is one change.
import * as path from 'node:path'

export interface CommittedChange
{
	// Status letter of `git diff --name-status`
	status: string
	// Path relative to the repository root, the new one for a rename
	path: string
	originalPath?: string
}

// Parse the output of `git diff --name-status -z`
export function parseNameStatus(output: string): CommittedChange[]
{
	const fields = output.split('\0')
	const changes: CommittedChange[] = []
	for (let i = 0; i + 1 < fields.length;)
	{
		const status = fields[i++][0]
		const originalPath = status === 'R' ? fields[i++] : undefined
		changes.push({ status, path: fields[i++], originalPath })
	}
	return changes
}

// A rename that changes the folder of the file is a move
function getAction({ status, path: filePath, originalPath }: CommittedChange)
{
	switch (status)
	{
		case 'A':
			return 'Add'
		case 'D':
			return 'Delete'
		case 'R':
			return path.posix.dirname(originalPath ?? filePath) === path.posix.dirname(filePath) ? 'Rename' : 'Move'
		default:
			return 'Update'
	}
}

function describeChange(change: CommittedChange)
{
	const action = getAction(change)
	return action === 'Move'
		? `${action} ${change.originalPath} to ${change.path}`
		: `${action} ${change.path}`
}

// Deepest folder containing all the files, if any
function findCommonFolder(filePaths: string[])
{
	const [first = [], ...others] = filePaths.map(filePath => filePath.split('/').slice(0, -1))
	let length = first.length
	for (const folders of others)
	{
		let i = 0
		while (i < length && folders[i] === first[i])
		{
			i++
		}
		length = i
	}
	return length > 0 ? `${first.slice(0, length).join('/')}/` : undefined
}

export function generateMessage(changes: CommittedChange[])
{
	const lines = changes.map(describeChange)

	if (changes.length > 1)
	{
		const actions = new Set(changes.map(getAction))
		const commonAction = actions.size === 1 ? [...actions][0] : undefined
		const commonFolder = findCommonFolder(changes.map(change => change.path))

		let summary = `${commonAction ?? 'Update'} ${changes.length} files`
		if (commonFolder)
		{
			// Moved files are described by where they went
			summary += commonAction === 'Move' ? ` to ${commonFolder}` : ` from ${commonFolder}`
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
