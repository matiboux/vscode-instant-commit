import { Status } from '../../src/api/git'
import { ensureGitStatusSource, getGitSourceFromStatus, statusToString } from '../../src/status'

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

describe('ensureGitStatusSource', () =>
{
	test('working tree statuses become index statuses', () =>
	{
		expect(ensureGitStatusSource(Status.MODIFIED, 'index')).toBe(Status.INDEX_MODIFIED)
		expect(ensureGitStatusSource(Status.UNTRACKED, 'index')).toBe(Status.INDEX_ADDED)
		expect(ensureGitStatusSource(Status.DELETED, 'index')).toBe(Status.INDEX_DELETED)
	})

	test('index statuses become working tree statuses', () =>
	{
		expect(ensureGitStatusSource(Status.INDEX_MODIFIED, 'workingTree')).toBe(Status.MODIFIED)
		expect(ensureGitStatusSource(Status.INDEX_ADDED, 'workingTree')).toBe(Status.UNTRACKED)
		expect(ensureGitStatusSource(Status.INDEX_DELETED, 'workingTree')).toBe(Status.DELETED)
		expect(ensureGitStatusSource(Status.INDEX_RENAMED, 'workingTree')).toBe(Status.MODIFIED)
		expect(ensureGitStatusSource(Status.INDEX_COPIED, 'workingTree')).toBe(Status.MODIFIED)
	})

	test('statuses already on the requested side are unchanged', () =>
	{
		expect(ensureGitStatusSource(Status.INDEX_MODIFIED, 'index')).toBe(Status.INDEX_MODIFIED)
		expect(ensureGitStatusSource(Status.MODIFIED, 'workingTree')).toBe(Status.MODIFIED)
	})
})

describe('statusToString', () =>
{
	test('additions', () =>
	{
		expect(statusToString(Status.INDEX_ADDED)).toBe('Add')
		expect(statusToString(Status.UNTRACKED)).toBe('Add')
	})

	test('deletions', () =>
	{
		expect(statusToString(Status.INDEX_DELETED)).toBe('Delete')
		expect(statusToString(Status.DELETED)).toBe('Delete')
	})

	test('renames and copies', () =>
	{
		expect(statusToString(Status.INDEX_RENAMED)).toBe('Rename')
		expect(statusToString(Status.INDEX_COPIED)).toBe('Copy')
	})

	test('anything else is an update', () =>
	{
		expect(statusToString(Status.MODIFIED)).toBe('Update')
		expect(statusToString(Status.INDEX_MODIFIED)).toBe('Update')
		expect(statusToString(undefined)).toBe('Update')
	})
})
