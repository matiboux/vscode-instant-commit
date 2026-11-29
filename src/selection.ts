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
