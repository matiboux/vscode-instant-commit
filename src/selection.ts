import type { Change as GitChange } from './api/git'
import type { GitSource } from './status'

export type PickedChange = [GitChange, GitSource]

function popFrom(changes: GitChange[], path: string)
{
	const index = changes.findIndex(change => change.uri.path === path)
	return index >= 0 ? changes.splice(index, 1)[0] : undefined
}

// Find the change to commit for a selected path, removing it from the given lists
// so that it is not picked twice.
// Selected in the staged group (`index` hint): commit what is staged, nothing more.
// Otherwise (changes group, explorer): commit the whole file from the working tree,
// which also covers its staged part.
export function popChange(stagedChanges: GitChange[], workingTreeChanges: GitChange[], path: string, sourceHint?: GitSource): PickedChange | undefined
{
	if (sourceHint === 'index')
	{
		const staged = popFrom(stagedChanges, path)
		if (staged)
		{
			return [staged, 'index']
		}

		const changed = popFrom(workingTreeChanges, path)
		return changed ? [changed, 'workingTree'] : undefined
	}

	const changed = popFrom(workingTreeChanges, path)
	if (changed)
	{
		popFrom(stagedChanges, path)
		return [changed, 'workingTree']
	}

	const staged = popFrom(stagedChanges, path)
	return staged ? [staged, 'index'] : undefined
}

// Find the changes to commit for a selected path, which may be a file or a folder.
// A folder stands for every change under it, including deleted files, which no longer exist on disk.
// A path without any change gives an empty list.
export function popChanges(stagedChanges: GitChange[], workingTreeChanges: GitChange[], path: string, sourceHint?: GitSource): PickedChange[]
{
	const exact = popChange(stagedChanges, workingTreeChanges, path, sourceHint)
	if (exact)
	{
		return [exact]
	}

	const prefix = path.endsWith('/') ? path : `${path}/`
	const picked: PickedChange[] = []
	for (const candidate of [...stagedChanges, ...workingTreeChanges])
	{
		if (!candidate.uri.path.startsWith(prefix))
		{
			continue
		}

		const change = popChange(stagedChanges, workingTreeChanges, candidate.uri.path, sourceHint)
		if (change)
		{
			picked.push(change)
		}
	}
	return picked
}
