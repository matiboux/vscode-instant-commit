import { applyMessagePrefix, type CommittedChange, generateMessage, parseNameStatus } from '../../src/message'

const modified = (path: string): CommittedChange => ({ status: 'M', path })
const added = (path: string): CommittedChange => ({ status: 'A', path })
const deleted = (path: string): CommittedChange => ({ status: 'D', path })
const renamed = (originalPath: string, path: string): CommittedChange => ({ status: 'R', path, originalPath })

const title = (...changes: CommittedChange[]) => generateMessage(changes).split('\n')[0]

describe('commit message', () =>
{
	test('a single change is its own title', () =>
	{
		expect(generateMessage([modified('src/a.ts')])).toBe('Update src/a.ts')
		expect(generateMessage([added('src/new.ts')])).toBe('Add src/new.ts')
		expect(generateMessage([deleted('src/old.ts')])).toBe('Delete src/old.ts')
		expect(generateMessage([{ status: 'T', path: 'link' }])).toBe('Update link')
	})

	test('several files get a summary title, a blank line and one line per file', () =>
	{
		expect(generateMessage([modified('src/a.ts'), modified('src/b.ts')]))
			.toBe('Update 2 files from src/\n\nUpdate src/a.ts\nUpdate src/b.ts')
	})

	test('summary names the deepest common folder, when there is one', () =>
	{
		expect(title(modified('src/a/x.ts'), modified('src/b/y.ts'))).toBe('Update 2 files from src/')
		expect(title(modified('src/a/x.ts'), modified('src/a/y.ts'))).toBe('Update 2 files from src/a/')
		expect(title(modified('src/ab/x.ts'), modified('src/a/y.ts'))).toBe('Update 2 files from src/')
		expect(title(modified('a.ts'), modified('src/b.ts'))).toBe('Update 2 files')
	})

	test('summary uses the shared action, or Update when they differ', () =>
	{
		expect(title(added('src/a.ts'), added('src/b.ts'))).toBe('Add 2 files from src/')
		expect(title(added('src/a.ts'), deleted('src/b.ts'))).toBe('Update 2 files from src/')
	})
})

describe('renamed files', () =>
{
	test('a rename within the same folder', () =>
	{
		expect(generateMessage([renamed('src/a.ts', 'src/b.ts')])).toBe('Rename src/b.ts')
	})

	test('a move names where the file comes from and goes to', () =>
	{
		expect(generateMessage([renamed('a.ts', 'src/a.ts')])).toBe('Move a.ts to src/a.ts')
	})

	test('several moved files get a "Move x files to" summary', () =>
	{
		expect(generateMessage([renamed('a.ts', 'src/a.ts'), renamed('b.ts', 'src/b.ts')]))
			.toBe('Move 2 files to src/\n\nMove a.ts to src/a.ts\nMove b.ts to src/b.ts')
	})

	test('moves mixed with other changes are summarised as updates', () =>
	{
		expect(title(renamed('a.ts', 'src/a.ts'), modified('src/b.ts'))).toBe('Update 2 files from src/')
	})
})

test('the output of git diff is read, renames having two paths', () =>
{
	expect(parseNameStatus('R087\0old name\0new name\0M\0a.ts\0')).toEqual([
		{ status: 'R', originalPath: 'old name', path: 'new name' },
		{ status: 'M', path: 'a.ts' },
	])
	expect(parseNameStatus('')).toEqual([])
})

describe('message prefix', () =>
{
	test('is prepended to the title only', () =>
	{
		const message = generateMessage([modified('src/a.ts'), modified('src/b.ts')])
		const lines = applyMessagePrefix(message, 'chore: ').split('\n')

		expect(lines[0]).toBe('chore: Update 2 files from src/')
		expect(lines.slice(1)).toEqual(message.split('\n').slice(1))
	})

	test('an empty prefix changes nothing', () =>
	{
		expect(applyMessagePrefix('Update a', '')).toBe('Update a')
	})
})
