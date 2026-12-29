import { type Change as GitChange, Status as GitStatus } from './api/git'
import type { GitSource } from './changes'

export type PickedChange = [GitChange, GitSource]

function popFrom(changes: GitChange[], path: string)
{
	const index = changes.findIndex(change => change.uri.path === path)
	return index >= 0 ? changes.splice(index, 1)[0] : undefined
}

// Whether a change touches something inside the folder. A rename also touches the
// folder it comes from, which matters when the file was moved out of it.
function isInFolder(change: GitChange, folderPath: string)
{
	const prefix = folderPath.endsWith('/') ? folderPath : `${folderPath}/`
	// A deleted change with a `renameUri` is a staged rename whose destination was deleted
	const isRename =
		change.status === GitStatus.INDEX_RENAMED
		|| (change.status === GitStatus.DELETED && change.renameUri !== undefined)
	return change.uri.path.startsWith(prefix)
		|| (isRename && change.originalUri.path.startsWith(prefix))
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
		const staged = popFrom(stagedChanges, path)
		// Keep the old path of a staged rename when committing destination edits.
		// The source still determines whether to take the index or working tree contents.
		if (staged?.status === GitStatus.INDEX_RENAMED)
		{
			if (changed.status === GitStatus.DELETED)
			{
				// Deleting the destination after staging a rename means the original
				// is deleted overall, not renamed. Keep both paths for the commit.
				return [{
					uri: changed.uri,
					originalUri: staged.originalUri,
					renameUri: staged.uri,
					status: GitStatus.DELETED,
				}, 'workingTree']
			}
			return [staged, 'workingTree']
		}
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

	const picked: PickedChange[] = []
	const candidates = sourceHint === 'index' ? [...stagedChanges] : [...stagedChanges, ...workingTreeChanges]
	for (const candidate of candidates)
	{
		if (!isInFolder(candidate, path))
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

export interface Selection
{
	path: string
	sourceHint?: GitSource
}

// Find the changes to commit for all the selected paths, each change at most once.
// `unmatched` lists the selected paths that no change accounts for.
export function popSelections(stagedChanges: GitChange[], workingTreeChanges: GitChange[], selections: Selection[])
{
	const picked: PickedChange[] = []
	const unmatched: string[] = []

	// Staged selections go last: a file also selected otherwise is committed whole
	const ordered = [...selections].sort((a, b) => Number(a.sourceHint === 'index') - Number(b.sourceHint === 'index'))
	for (const { path, sourceHint } of ordered)
	{
		const changes = popChanges(stagedChanges, workingTreeChanges, path, sourceHint)
		picked.push(...changes)

		const isCovered = picked.some(([change]) => change.uri.path === path || isInFolder(change, path))
		if (changes.length === 0 && !isCovered && !unmatched.includes(path))
		{
			unmatched.push(path)
		}
	}

	return { picked, unmatched }
}

// Find the changes listed by the selected group headers of the Source Control view.
// `unknown` lists the ids of the groups that are not supported.
export function pickGroups(stagedChanges: GitChange[], workingTreeChanges: GitChange[], groupIds: string[])
{
	const picked = new Map<GitChange, GitSource>()
	const unknown: string[] = []

	const pick = (changes: GitChange[], source: GitSource) =>
	{
		for (const change of changes)
		{
			picked.set(change, source)
		}
	}

	for (const groupId of groupIds)
	{
		switch (groupId)
		{
			case 'index':
				pick(stagedChanges, 'index')
				break
			case 'workingTree':
				pick(workingTreeChanges, 'workingTree')
				break
			// Shown apart from the other changes with `git.untrackedChanges: separate`
			case 'untracked':
				pick(workingTreeChanges.filter(change => change.status === GitStatus.UNTRACKED), 'workingTree')
				break
			default:
				unknown.push(groupId)
		}
	}

	return { picked: [...picked], unknown }
}
