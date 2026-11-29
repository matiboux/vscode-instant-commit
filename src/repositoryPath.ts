import * as path from 'node:path'

// Whether a path is the folder itself or located inside it.
// A plain `startsWith` would wrongly match siblings sharing a prefix (`/a/repo-other` vs `/a/repo`).
export function isPathInside(folderPath: string, filePath: string)
{
	const relative = path.relative(folderPath, filePath)
	return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

// Pick the deepest folder containing the path, so nested repositories win over their parent.
export function findDeepestContaining<T>(items: T[], getFolderPath: (item: T) => string, filePath: string): T | undefined
{
	let best: T | undefined
	let bestLength = -1
	for (const item of items)
	{
		const folderPath = getFolderPath(item)
		if (folderPath.length > bestLength && isPathInside(folderPath, filePath))
		{
			best = item
			bestLength = folderPath.length
		}
	}
	return best
}

export type SingleContainer<T> =
	| { kind: 'found', item: T }
	| { kind: 'unmatched', filePath: string }
	| { kind: 'mixed' }

// Find the one folder containing all the paths, or tell why there is none
export function findSingleContaining<T>(items: T[], getFolderPath: (item: T) => string, filePaths: string[]): SingleContainer<T> | undefined
{
	let found: T | undefined
	for (const filePath of filePaths)
	{
		const item = findDeepestContaining(items, getFolderPath, filePath)
		if (item === undefined)
		{
			return { kind: 'unmatched', filePath }
		}
		if (found !== undefined && found !== item)
		{
			return { kind: 'mixed' }
		}
		found = item
	}
	return found === undefined ? undefined : { kind: 'found', item: found }
}
