import { Status } from '../src/api/git'
import { getGitSourceFromStatus } from '../src/status'

describe('getGitSourceFromStatus', () =>
{
	test('index statuses come from the index', () =>
	{
		for (const status of [
			Status.INDEX_MODIFIED,
			Status.INDEX_ADDED,
			Status.INDEX_DELETED,
			Status.INDEX_RENAMED,
			Status.INDEX_COPIED,
		])
		{
			expect(getGitSourceFromStatus(status)).toBe('index')
		}
	})

	test('other statuses come from the working tree', () =>
	{
		for (const status of [Status.MODIFIED, Status.DELETED, Status.UNTRACKED])
		{
			expect(getGitSourceFromStatus(status)).toBe('workingTree')
		}
	})
})
