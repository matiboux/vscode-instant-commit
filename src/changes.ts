import * as path from 'node:path'

import { type Change as GitChange, Status as GitStatus } from './api/git'

// Where the content to commit is taken from
export type GitSource = 'index' | 'workingTree'

// A selected file, and the paths that have to be committed for it
export class FileChange
{
	path: string
	relativePath: string
	// Old path to commit along with the new one
	renameOriginalRelativePath: string | undefined
	change: GitChange | undefined
	source: GitSource

	constructor(change: GitChange, rootPath: string, source: GitSource)
	constructor(path: string, rootPath: string)
	constructor(change: string | GitChange, rootPath: string, source: GitSource = 'workingTree')
	{
		const toRelative = (filePath: string) => path.relative(rootPath, filePath).replace(/\\/g, '/')

		this.change = typeof change === 'string' ? undefined : change
		this.path = typeof change === 'string' ? change : change.uri.path
		this.relativePath = toRelative(this.path)
		this.source = source

		if (
			typeof change !== 'string'
			&& (change.status === GitStatus.INDEX_RENAMED
				|| change.status === GitStatus.INTENT_TO_RENAME
				|| (change.status === GitStatus.DELETED && change.renameUri?.path === change.uri.path))
		)
		{
			const originalPath = change.originalUri?.path
			if (originalPath !== undefined && originalPath !== this.path)
			{
				this.renameOriginalRelativePath = toRelative(originalPath)
			}
		}
	}

	// Old path that still has to be staged: other renames have it removed from the index already
	get unstagedOriginalPath()
	{
		return this.change?.status === GitStatus.INTENT_TO_RENAME ? this.change.originalUri.path : undefined
	}
}
