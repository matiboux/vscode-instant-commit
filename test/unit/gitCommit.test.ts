import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { type Change as GitChange, Status } from '../../src/api/git'
import { FileChange } from '../../src/changes'
import { chunkPaths, commitOnly, getHead, NothingToCommitError, undoCommit } from '../../src/gitCommit'
import { popChanges, popSelections } from '../../src/selection'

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

	test.each([false, true])('detects a same-size edit when copying a racily clean index (other staged: %s)', async otherStaged =>
	{
		// Reproduce a racy index entry without relying on wall-clock timing or
		// the filesystem's timestamp resolution. Ignore ctime like repositories
		// configured for filesystems where it is not reliable.
		git('config', 'core.trustctime', 'false')
		const file = path.join(root, 'a.txt')
		const index = path.join(root, '.git', 'index')
		const timestamp = new Date('2024-01-01T00:00:00.500Z')
		fs.utimesSync(file, timestamp, timestamp)
		git('add', 'a.txt')
		if (otherStaged)
		{
			write('b.txt', 'other staged\n')
			git('add', 'b.txt')
		}
		fs.utimesSync(index, timestamp, timestamp)
		write('a.txt', 'changed\n')
		fs.utimesSync(file, timestamp, timestamp)

		expect(git('diff', '--name-only').trim()).toBe('a.txt')
		await commitOnly(root, [fromWorkingTree('a.txt', Status.MODIFIED)])

		expect(lastFiles()).toEqual(['a.txt'])
		expect(git('show', 'HEAD:a.txt')).toBe('changed\n')
		expect(status()).toEqual(otherStaged ? ['M  b.txt'] : [])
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

	test('an intent-to-add rename is committed with the removal of the old path', async () =>
	{
		fs.renameSync(path.join(root, 'a.txt'), path.join(root, 'moved.txt'))
		git('add', '-N', 'moved.txt')
		const rename = new FileChange(
			{
				uri: { path: path.join(root, 'moved.txt') },
				originalUri: { path: path.join(root, 'a.txt') },
				status: Status.INTENT_TO_RENAME,
			} as unknown as GitChange,
			root,
			'workingTree',
		)

		await commitOnly(root, [rename])

		expect(lastMessage()).toBe('Rename moved.txt')
		expect(git('ls-tree', '--name-only', 'HEAD').split('\n').filter(Boolean)).toEqual(['b.txt', 'c.txt', 'moved.txt'])
		expect(status()).toEqual([])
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

describe('staged renames selected individually or through a folder', () =>
{
	const oldName = 'notes/old name.txt'
	const newName = 'notes/new name.txt'

	function stageRename()
	{
		fs.mkdirSync(path.join(root, 'notes'))
		write(oldName, 'original\n')
		git('add', oldName)
		git('commit', '-q', '-m', 'add note')
		git('mv', oldName, newName)
		write('b.txt', 'other staged\n')
		git('add', 'b.txt')
		return {
			uri: { path: path.join(root, newName) },
			originalUri: { path: path.join(root, oldName) },
			renameUri: { path: path.join(root, newName) },
			status: Status.INDEX_RENAMED,
		} as unknown as GitChange
	}

	test.each([
		['file in staged changes', newName, 'index'],
		['folder in staged changes', 'notes', 'index'],
		['file in explorer', newName, undefined],
		['folder in explorer', 'notes', undefined],
	] as const)('%s commits both sides and leaves unrelated changes staged', async (_label, selected, hint) =>
	{
		const rename = stageRename()
		const staged = [rename, { uri: { path: path.join(root, 'b.txt') }, status: Status.INDEX_MODIFIED } as unknown as GitChange]
		const files = popChanges(staged, [], path.join(root, selected), hint)
			.map(([change, source]) => new FileChange(change, root, source))

		await commitOnly(root, files)

		expect(lastMessage()).toBe(`Rename ${newName}`)
		expect(git('show', '--format=', '--name-status', '-M', 'HEAD').trim())
			.toBe(`R100\t${oldName}\t${newName}`)
		expect(git('show', `HEAD:${newName}`)).toBe('original\n')
		expect(status()).toEqual(['M  b.txt'])
	})

	test('committing a staged rename leaves edits to its destination unstaged', async () =>
	{
		const rename = stageRename()
		write(newName, 'original\nunstaged\n')

		await commitOnly(root, [new FileChange(rename, root, 'index')])

		expect(git('show', `HEAD:${newName}`)).toBe('original\n')
		expect(status()).toEqual([` M "${newName}"`, 'M  b.txt'])
	})

	test('a staged rename leaves a recreated original path untracked', async () =>
	{
		const rename = stageRename()
		write(oldName, 'recreated\n')

		await commitOnly(root, [new FileChange(rename, root, 'index')])

		expect(git('show', `HEAD:${newName}`)).toBe('original\n')
		expect(git('ls-tree', '-r', '--name-only', 'HEAD').split('\n')).not.toContain(oldName)
		expect(read(oldName)).toBe('recreated\n')
		expect(status()).toEqual([`?? "${oldName}"`, 'M  b.txt'])
	})

	test('a staged copy does not pick an unrelated edit of its original', async () =>
	{
		write('a.txt', 'staged edit\n')
		write('copy.txt', 'initial\n')
		git('add', 'a.txt', 'copy.txt')
		const copy = {
			uri: { path: path.join(root, 'copy.txt') },
			originalUri: { path: path.join(root, 'a.txt') },
			renameUri: { path: path.join(root, 'copy.txt') },
			status: Status.INDEX_COPIED,
		} as unknown as GitChange

		await commitOnly(root, [new FileChange(copy, root, 'index')])

		expect(git('show', 'HEAD:a.txt')).toBe('initial\n')
		expect(git('show', 'HEAD:copy.txt')).toBe('initial\n')
		expect(status()).toEqual(['M  a.txt'])
	})

	test('deleting the staged rename destination commits the original deletion', async () =>
	{
		const rename = stageRename()
		fs.rmSync(path.join(root, newName))
		const changed = { uri: { path: path.join(root, newName) }, status: Status.DELETED } as unknown as GitChange
		const files = popChanges([rename], [changed], path.join(root, 'notes'))
			.map(([change, source]) => new FileChange(change, root, source))

		await commitOnly(root, files)

		expect(lastMessage()).toBe(`Delete ${oldName}`)
		expect(git('show', '--format=', '--name-status', 'HEAD').trim()).toBe(`D\t${oldName}`)
		expect(status()).toEqual(['M  b.txt'])
	})

	test('explorer selection includes the destination edits and the original deletion', async () =>
	{
		const rename = stageRename()
		write(newName, 'original\nunstaged\n')
		const changed = { uri: { path: path.join(root, newName) }, status: Status.MODIFIED } as unknown as GitChange
		const files = popChanges([rename], [changed], path.join(root, 'notes'))
			.map(([change, source]) => new FileChange(change, root, source))

		await commitOnly(root, files)

		expect(lastMessage()).toBe(`Rename ${newName}`)
		expect(git('show', `HEAD:${newName}`)).toBe('original\nunstaged\n')
		expect(git('ls-tree', '-r', '--name-only', 'HEAD').split('\n')).not.toContain(oldName)
		expect(status()).toEqual(['M  b.txt'])
	})
})

describe('files moved out of the selected folder', () =>
{
	function stageMove()
	{
		fs.mkdirSync(path.join(root, 'src'))
		write('src/moved.txt', 'original\n')
		git('add', 'src')
		git('commit', '-q', '-m', 'add src')
		fs.mkdirSync(path.join(root, 'lib'))
		git('mv', 'src/moved.txt', 'lib/moved.txt')
		return {
			uri: { path: path.join(root, 'lib/moved.txt') },
			originalUri: { path: path.join(root, 'src/moved.txt') },
			renameUri: { path: path.join(root, 'lib/moved.txt') },
			status: Status.INDEX_RENAMED,
		} as unknown as GitChange
	}

	async function commitSelected(staged: GitChange[], ...folders: string[])
	{
		const { picked, unmatched } = popSelections(staged, [], folders.map(folder => ({ path: path.join(root, folder) })))
		expect(unmatched).toEqual([])
		await commitOnly(root, picked.map(([change, source]) => new FileChange(change, root, source)))
	}

	test.each([
		['the source folder', ['src']],
		['the source then the destination folder', ['src', 'lib']],
		['the destination then the source folder', ['lib', 'src']],
	])('selecting %s commits the move', async (_label, folders) =>
	{
		await commitSelected([stageMove()], ...folders)

		expect(lastMessage()).toBe('Move src/moved.txt to lib/moved.txt')
		expect(git('show', '--format=', '--name-status', '-M', 'HEAD').trim()).toBe('R100\tsrc/moved.txt\tlib/moved.txt')
		expect(status()).toEqual([])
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

test('paths are split to keep command lines short, however long they are', () =>
{
	const paths = Array.from({ length: 500 }, (_, i) => `${'folder/'.repeat(30)}${i}`)
	const chunks = chunkPaths(paths)

	expect(chunks.flat()).toEqual(paths)
	for (const chunk of chunks)
	{
		expect(chunk.join('" "').length).toBeLessThan(32000)
	}
	expect(chunkPaths([])).toEqual([])
})
