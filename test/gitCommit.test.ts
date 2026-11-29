import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { type Change as GitChange, Status } from '../src/api/git'
import { FileChange } from '../src/changes'
import { commitOnly, getHead, NothingToCommitError, undoCommit } from '../src/gitCommit'

let root: string

function git(...args: string[])
{
	return execFileSync('git', args, { cwd: root, encoding: 'utf8' })
}

function write(file: string, content: string)
{
	fs.writeFileSync(path.join(root, file), content)
}

function read(file: string)
{
	return fs.readFileSync(path.join(root, file), 'utf8')
}

// Same shape as what the git extension reports
function fromWorkingTree(file: string, status: Status)
{
	return new FileChange(
		{ uri: { path: path.join(root, file) }, status } as unknown as GitChange,
		root,
		'workingTree',
	)
}

function fromIndex(file: string, status: Status)
{
	return new FileChange(
		{ uri: { path: path.join(root, file) }, status } as unknown as GitChange,
		root,
		'index',
	)
}

function status()
{
	return git('status', '--porcelain').split('\n').filter(Boolean).sort()
}

function lastMessage()
{
	return git('log', '-1', '--format=%B').trim()
}

function lastFiles()
{
	return git('show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean).sort()
}

beforeEach(() =>
{
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'instant-commit-test-'))
	git('init', '-q')
	git('config', 'user.email', 'test@example.com')
	git('config', 'user.name', 'Test')
	git('config', 'commit.gpgsign', 'false')

	for (const file of ['a.txt', 'b.txt', 'c.txt'])
	{
		write(file, 'initial\n')
	}
	git('add', '.')
	git('commit', '-q', '-m', 'initial')
})

afterEach(() =>
{
	fs.rmSync(root, { recursive: true, force: true })
})

describe('instant commit of picked files only', () =>
{
	test('a working tree file is committed whole, including its staged part', async () =>
	{
		write('a.txt', 'staged\n')
		git('add', 'a.txt')
		write('a.txt', 'staged\nunstaged\n')

		await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])

		expect(lastFiles()).toEqual(['a.txt'])
		expect(git('show', 'HEAD:a.txt')).toBe('staged\nunstaged\n')
		expect(status()).toEqual([])
	})

	test('other staged files stay staged and other unstaged files stay unstaged', async () =>
	{
		write('a.txt', 'changed\n')
		write('b.txt', 'staged\n')
		git('add', 'b.txt')
		write('c.txt', 'unstaged\n')

		await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])

		expect(lastFiles()).toEqual(['a.txt'])
		expect(status()).toEqual([' M c.txt', 'M  b.txt'])
	})

	test('a staged file is committed as staged, without its unstaged edits', async () =>
	{
		write('b.txt', 'staged\n')
		git('add', 'b.txt')
		write('b.txt', 'staged\nunstaged\n')

		await commitOnly(root, [fromIndex('b.txt', Status.INDEX_MODIFIED)])

		expect(lastFiles()).toEqual(['b.txt'])
		expect(git('show', 'HEAD:b.txt')).toBe('staged\n')
		expect(read('b.txt')).toBe('staged\nunstaged\n')
		expect(status()).toEqual([' M b.txt'])
	})

	test('a staged file leaves the other staged files staged', async () =>
	{
		write('a.txt', 'one\n')
		write('b.txt', 'two\n')
		git('add', 'a.txt', 'b.txt')

		await commitOnly(root, [fromIndex('a.txt', Status.INDEX_MODIFIED)])

		expect(lastFiles()).toEqual(['a.txt'])
		expect(status()).toEqual(['M  b.txt'])
	})

	test('an untracked file is added and committed', async () =>
	{
		write('new.txt', 'new\n')

		await commitOnly(root, [fromWorkingTree('new.txt', Status.UNTRACKED)])

		expect(lastFiles()).toEqual(['new.txt'])
		expect(lastMessage()).toBe('Add new.txt')
		expect(status()).toEqual([])
	})

	test('a deleted file is committed as a deletion', async () =>
	{
		fs.rmSync(path.join(root, 'a.txt'))

		await commitOnly(root, [fromWorkingTree('a.txt', Status.DELETED)])

		expect(lastFiles()).toEqual(['a.txt'])
		expect(lastMessage()).toBe('Delete a.txt')
		expect(status()).toEqual([])
	})

	test('a modified and an untracked file can be committed together', async () =>
	{
		write('a.txt', 'changed\n')
		write('new.txt', 'new\n')
		write('b.txt', 'other\n')

		await commitOnly(root, [
			fromWorkingTree('a.txt', Status.MODIFIED),
			fromWorkingTree('new.txt', Status.UNTRACKED),
		])

		expect(lastFiles()).toEqual(['a.txt', 'new.txt'])
		expect(lastMessage().split('\n')[0]).toBe('Update 2 files')
		expect(status()).toEqual([' M b.txt'])
	})

	test('the commit message describes only the picked files', async () =>
	{
		write('a.txt', 'changed\n')
		write('b.txt', 'staged\n')
		git('add', 'b.txt')

		const message = await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])

		expect(message).toBe('Update a.txt')
		expect(lastMessage()).toBe('Update a.txt')
	})

	test('file names with special characters are taken literally', async () =>
	{
		write('[x]*.txt', 'one\n')
		write('x.txt', 'two\n')

		await commitOnly(root, [fromWorkingTree('[x]*.txt', Status.UNTRACKED)])

		expect(lastFiles()).toEqual(['[x]*.txt'])
		expect(status()).toEqual(['?? x.txt'])
	})
})

describe('message formatting', () =>
{
	test('the formatted message is the one committed', async () =>
	{
		write('a.txt', 'changed\n')

		const message = await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)], generated => `chore: ${generated}`)

		expect(message).toBe('chore: Update a.txt')
		expect(lastMessage()).toBe('chore: Update a.txt')
	})

	test('cancelling commits nothing and keeps the real index untouched', async () =>
	{
		write('a.txt', 'changed\n')
		write('b.txt', 'staged\n')
		git('add', 'b.txt')
		const head = git('rev-parse', 'HEAD')

		const message = await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)], () => undefined)

		expect(message).toBeUndefined()
		expect(git('rev-parse', 'HEAD')).toBe(head)
		expect(status()).toEqual([' M a.txt', 'M  b.txt'])
	})
})

describe('undo', () =>
{
	test('a soft reset puts the committed changes back in the index', async () =>
	{
		write('a.txt', 'changed\n')
		await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])

		await undoCommit(root, await getHead(root))

		expect(lastMessage()).toBe('initial')
		expect(status()).toEqual(['M  a.txt'])
	})

	test('refuses when HEAD has moved', async () =>
	{
		write('a.txt', 'changed\n')
		await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])
		const head = await getHead(root)
		git('commit', '-q', '--allow-empty', '-m', 'later')

		await expect(undoCommit(root, head)).rejects.toThrow('HEAD has moved')
		expect(lastMessage()).toBe('later')
	})

	test('refuses to undo the first commit', async () =>
	{
		await expect(undoCommit(root, await getHead(root))).rejects.toThrow('first commit')
	})
})

describe('nothing to commit', () =>
{
	test('an unchanged file is refused, leaving everything as it was', async () =>
	{
		write('b.txt', 'staged\n')
		git('add', 'b.txt')
		const head = git('rev-parse', 'HEAD')

		await expect(commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])).rejects.toBeInstanceOf(NothingToCommitError)

		expect(git('rev-parse', 'HEAD')).toBe(head)
		expect(status()).toEqual(['M  b.txt'])
	})

	test('the message is not requested when there is nothing to commit', async () =>
	{
		const refine = jest.fn(message => message)

		await expect(commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)], refine)).rejects.toThrow('Nothing to commit')

		expect(refine).not.toHaveBeenCalled()
	})
})
