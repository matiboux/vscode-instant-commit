import * as path from 'path'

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
