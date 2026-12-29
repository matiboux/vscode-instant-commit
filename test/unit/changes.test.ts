import { type Change as GitChange, Status } from '../../src/api/git'
import { applyMessagePrefix, FileChange, generateMessage } from '../../src/changes'

const ROOT = '/repo'

function workingTree(relativePath: string, status: Status)
{
	return new FileChange(
		{ uri: { path: `${ROOT}/${relativePath}` }, status } as unknown as GitChange,
		ROOT,
		'workingTree',
	)
}

function staged(relativePath: string, status: Status)
{
	return new FileChange(
		{ uri: { path: `${ROOT}/${relativePath}` }, status } as unknown as GitChange,
		ROOT,
		'index',
	)
}

describe('commit message', () =>
{
	test('single modified file', () =>
	{
		expect(generateMessage([workingTree('src/a.ts', Status.MODIFIED)])).toBe('Update src/a.ts')
	})

	test('single untracked file is an addition', () =>
	{
		expect(generateMessage([workingTree('src/new.ts', Status.UNTRACKED)])).toBe('Add src/new.ts')
	})

	test('single deleted file', () =>
	{
		expect(generateMessage([workingTree('src/old.ts', Status.DELETED)])).toBe('Delete src/old.ts')
	})

	test('staged statuses are described too', () =>
	{
		expect(generateMessage([staged('a.ts', Status.INDEX_ADDED)])).toBe('Add a.ts')
		expect(generateMessage([staged('a.ts', Status.INDEX_DELETED)])).toBe('Delete a.ts')
		expect(generateMessage([staged('a.ts', Status.INDEX_RENAMED)])).toBe('Rename a.ts')
		expect(generateMessage([staged('a.ts', Status.INDEX_COPIED)])).toBe('Copy a.ts')
		expect(generateMessage([staged('a.ts', Status.INDEX_MODIFIED)])).toBe('Update a.ts')
	})

	test('several files get a summary title, a blank line and one line per file', () =>
	{
		const message = generateMessage([
			workingTree('src/a.ts', Status.MODIFIED),
			workingTree('src/b.ts', Status.MODIFIED),
		])

		expect(message).toBe('Update 2 files from src/\n\nUpdate src/a.ts\nUpdate src/b.ts')
	})

	test('summary names the deepest common folder', () =>
	{
		const nested = generateMessage([
			workingTree('src/a/x.ts', Status.MODIFIED),
			workingTree('src/b/y.ts', Status.MODIFIED),
		])
		expect(nested.split('\n')[0]).toBe('Update 2 files from src/')

		const sameFolder = generateMessage([
			workingTree('src/a/x.ts', Status.MODIFIED),
			workingTree('src/a/y.ts', Status.MODIFIED),
		])
		expect(sameFolder.split('\n')[0]).toBe('Update 2 files from src/a/')
	})

	test('summary names the common folder only when there is one', () =>
	{
		const message = generateMessage([
			workingTree('a.ts', Status.MODIFIED),
			workingTree('src/b.ts', Status.MODIFIED),
		])

		expect(message.split('\n')[0]).toBe('Update 2 files')
	})

	test('summary uses the shared action, or Update when they differ', () =>
	{
		const sameAction = generateMessage([
			workingTree('src/a.ts', Status.UNTRACKED),
			staged('src/b.ts', Status.INDEX_ADDED),
		])
		expect(sameAction.split('\n')[0]).toBe('Add 2 files from src/')

		const mixed = generateMessage([
			workingTree('src/a.ts', Status.UNTRACKED),
			workingTree('src/b.ts', Status.DELETED),
		])
		expect(mixed.split('\n')[0]).toBe('Update 2 files from src/')
	})
})

describe('moved files', () =>
{
	function moved(from: string, to: string)
	{
		return new FileChange(
			{
				uri: { path: `${ROOT}/${to}` },
				originalUri: { path: `${ROOT}/${from}` },
				status: Status.INDEX_RENAMED,
			} as unknown as GitChange,
			ROOT,
			'index',
		)
	}

	test('a single moved file names where it comes from and goes to', () =>
	{
		expect(generateMessage([moved('a.ts', 'src/a.ts')])).toBe('Move a.ts to src/a.ts')
	})

	test('a rename within the same folder is still a rename', () =>
	{
		expect(generateMessage([moved('src/a.ts', 'src/b.ts')])).toBe('Rename src/b.ts')
	})

	test('several moved files get a "Move x files to" summary', () =>
	{
		const message = generateMessage([moved('a.ts', 'src/a.ts'), moved('b.ts', 'src/b.ts')])

		expect(message).toBe('Move 2 files to src/\n\nMove a.ts to src/a.ts\nMove b.ts to src/b.ts')
	})

	test('deleted rename destinations use the original folder in the summary', () =>
	{
		const change = new FileChange(
			{
				uri: { path: `${ROOT}/new/a.ts` },
				originalUri: { path: `${ROOT}/old/a.ts` },
				renameUri: { path: `${ROOT}/new/a.ts` },
				status: Status.DELETED,
			} as unknown as GitChange,
			ROOT,
			'workingTree',
		)
		const deleted = workingTree('old/b.ts', Status.DELETED)

		expect(generateMessage([change, deleted])).toBe('Delete 2 files from old/\n\nDelete old/a.ts\nDelete old/b.ts')
		expect(generateMessage([deleted, change])).toBe('Delete 2 files from old/\n\nDelete old/b.ts\nDelete old/a.ts')
	})

	test('moves mixed with other changes are summarised as updates', () =>
	{
		const message = generateMessage([moved('a.ts', 'src/a.ts'), workingTree('src/b.ts', Status.MODIFIED)])

		expect(message.split('\n')[0]).toBe('Update 2 files from src/')
	})
})

describe('file change', () =>
{
	test('a change keeps the source it was picked from', () =>
	{
		expect(staged('a.ts', Status.INDEX_MODIFIED).source).toBe('index')
		expect(workingTree('a.ts', Status.MODIFIED).source).toBe('workingTree')
	})

	test('a change picked from the working tree gets a working tree status', () =>
	{
		expect(workingTree('a.ts', Status.INDEX_ADDED).status).toBe(Status.UNTRACKED)
		expect(workingTree('a.ts', Status.INDEX_MODIFIED).status).toBe(Status.MODIFIED)
	})

	test('a plain path is a working tree change', () =>
	{
		expect(new FileChange(`${ROOT}/a.ts`, ROOT).source).toBe('workingTree')
	})
})

describe('message prefix', () =>
{
	test('is prepended to the title only', () =>
	{
		const message = generateMessage([
			workingTree('src/a.ts', Status.MODIFIED),
			workingTree('src/b.ts', Status.MODIFIED),
		])
		const lines = applyMessagePrefix(message, 'chore: ').split('\n')

		expect(lines[0]).toBe('chore: Update 2 files from src/')
		expect(lines.slice(1)).toEqual(message.split('\n').slice(1))
	})

	test('an empty prefix changes nothing', () =>
	{
		expect(applyMessagePrefix('Update a', '')).toBe('Update a')
	})
})
