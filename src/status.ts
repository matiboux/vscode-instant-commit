import { Status as GitStatus } from './api/git'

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

export function statusToString(status: GitStatus | undefined)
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
		case GitStatus.INTENT_TO_RENAME:
			return 'Rename'
		case GitStatus.INDEX_COPIED:
			return 'Copy'
		default:
			return 'Update'
	}
}
