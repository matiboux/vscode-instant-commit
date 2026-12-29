// Right-click > Instant Commit on one or more files in the Source Control view
import { message, useWorkspace } from '../support/workspace'

const env = useWorkspace()

beforeEach(() =>
{
	env.workspace.commitFiles('README.md', 'src/a.ts', 'src/b.ts', 'src/c.ts')
})

describe('files under "Changes"', () =>
{
	test('one modified file', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')

		await workspace.commitRows(workspace.changes('src/a.ts'))

		expect(workspace.message()).toBe('Update src/a.ts')
		expect(workspace.status()).toEqual([])
	})

	test('one untracked file', async () =>
	{
		const { workspace } = env
		workspace.write('src/new.ts')

		await workspace.commitRows(workspace.changes('src/new.ts'))

		expect(workspace.message()).toBe('Add src/new.ts')
		expect(workspace.status()).toEqual([])
	})

	test('one deleted file', async () =>
	{
		const { workspace } = env
		workspace.remove('src/a.ts')

		await workspace.commitRows(workspace.changes('src/a.ts'))

		expect(workspace.message()).toBe('Delete src/a.ts')
		expect(workspace.status()).toEqual([])
	})

	test('several files of one folder, leaving the others alone', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.edit('src/b.ts')
		workspace.edit('src/c.ts')

		await workspace.commitRows(workspace.changes('src/a.ts', 'src/b.ts'))

		expect(workspace.message()).toBe(message('Update 2 files from src/', 'Update src/a.ts', 'Update src/b.ts'))
		expect(workspace.status()).toEqual([' M src/c.ts'])
	})

	test('files with different kinds of changes, without a common folder', async () =>
	{
		const { workspace } = env
		workspace.edit('README.md')
		workspace.remove('src/a.ts')
		workspace.write('src/new.ts')

		await workspace.commitRows(workspace.changes('README.md', 'src/a.ts', 'src/new.ts'))

		expect(workspace.message()).toBe(message('Update 3 files', 'Update README.md', 'Delete src/a.ts', 'Add src/new.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('a file leaves the other staged files staged', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.edit('src/b.ts')
		workspace.stage('src/b.ts')

		await workspace.commitRows(workspace.changes('src/a.ts'))

		expect(workspace.message()).toBe('Update src/a.ts')
		expect(workspace.status()).toEqual(['M  src/b.ts'])
	})

	test('only the new file of a moved one is an addition', async () =>
	{
		const { workspace } = env
		workspace.move('src/a.ts', 'lib/a.ts')

		await workspace.commitRows(workspace.changes('lib/a.ts'))

		expect(workspace.message()).toBe('Add lib/a.ts')
		expect(workspace.status()).toEqual([' D src/a.ts'])
	})

	test('both rows of a moved file are a move', async () =>
	{
		const { workspace } = env
		workspace.move('src/a.ts', 'lib/a.ts')

		await workspace.commitRows(workspace.changes('src/a.ts', 'lib/a.ts'))

		expect(workspace.committed()).toEqual(['R src/a.ts lib/a.ts'])
		expect(workspace.message()).toBe('Move src/a.ts to lib/a.ts')
		expect(workspace.status()).toEqual([])
	})

	test('both rows of a renamed file are a rename', async () =>
	{
		const { workspace } = env
		workspace.move('src/a.ts', 'src/z.ts')

		await workspace.commitRows(workspace.changes('src/a.ts', 'src/z.ts'))

		expect(workspace.message()).toBe('Rename src/z.ts')
		expect(workspace.status()).toEqual([])
	})

	test('all the rows of several moved files are moves', async () =>
	{
		const { workspace } = env
		workspace.move('src/a.ts', 'lib/a.ts')
		workspace.move('src/b.ts', 'lib/b.ts')

		await workspace.commitRows(workspace.changes('src/a.ts', 'src/b.ts', 'lib/a.ts', 'lib/b.ts'))

		expect(workspace.message()).toBe(message('Move 2 files to lib/', 'Move src/a.ts to lib/a.ts', 'Move src/b.ts to lib/b.ts'))
		expect(workspace.status()).toEqual([])
	})
})

describe('files under "Staged Changes"', () =>
{
	test('one file is committed as staged, without its later edits', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.stage('src/a.ts')
		workspace.edit('src/a.ts')

		await workspace.commitRows(workspace.staged('src/a.ts'))

		expect(workspace.message()).toBe('Update src/a.ts')
		expect(workspace.status()).toEqual([' M src/a.ts'])
	})

	test('one deleted file, leaving the other staged files staged', async () =>
	{
		const { workspace } = env
		workspace.remove('src/a.ts')
		workspace.edit('src/b.ts')
		workspace.stage('src/a.ts', 'src/b.ts')

		await workspace.commitRows(workspace.staged('src/a.ts'))

		expect(workspace.message()).toBe('Delete src/a.ts')
		expect(workspace.status()).toEqual(['M  src/b.ts'])
	})

	test('a renamed file', async () =>
	{
		const { workspace } = env
		workspace.stageMove('src/a.ts', 'src/z.ts')

		await workspace.commitRows(workspace.staged('src/z.ts'))

		expect(workspace.committed()).toEqual(['R src/a.ts src/z.ts'])
		expect(workspace.message()).toBe('Rename src/z.ts')
		expect(workspace.status()).toEqual([])
	})

	test('a moved file', async () =>
	{
		const { workspace } = env
		workspace.stageMove('src/a.ts', 'lib/a.ts')

		await workspace.commitRows(workspace.staged('lib/a.ts'))

		expect(workspace.committed()).toEqual(['R src/a.ts lib/a.ts'])
		expect(workspace.message()).toBe('Move src/a.ts to lib/a.ts')
		expect(workspace.status()).toEqual([])
	})

	test('several moved files', async () =>
	{
		const { workspace } = env
		workspace.stageMove('src/a.ts', 'lib/a.ts')
		workspace.stageMove('src/b.ts', 'lib/b.ts')

		await workspace.commitRows(workspace.staged('lib/a.ts', 'lib/b.ts'))

		expect(workspace.message()).toBe(message('Move 2 files to lib/', 'Move src/a.ts to lib/a.ts', 'Move src/b.ts to lib/b.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('a moved file which was edited afterwards is committed without the edits', async () =>
	{
		const { workspace } = env
		workspace.stageMove('src/a.ts', 'lib/a.ts')
		workspace.edit('lib/a.ts')

		await workspace.commitRows(workspace.staged('lib/a.ts'))

		expect(workspace.message()).toBe('Move src/a.ts to lib/a.ts')
		expect(workspace.status()).toEqual([' M lib/a.ts'])
	})
})

describe('files under both "Staged Changes" and "Changes"', () =>
{
	test('the "Changes" row of a moved file includes the move and the edits', async () =>
	{
		const { workspace } = env
		workspace.stageMove('src/a.ts', 'lib/a.ts')
		workspace.edit('lib/a.ts')

		await workspace.commitRows(workspace.changes('lib/a.ts'))

		expect(workspace.message()).toBe('Move src/a.ts to lib/a.ts')
		expect(workspace.status()).toEqual([])
	})

	test('selecting both rows of a file commits it whole, once', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.stage('src/a.ts')
		workspace.edit('src/a.ts')

		await workspace.commitRows(workspace.staged('src/a.ts'), workspace.changes('src/a.ts'))

		expect(workspace.message()).toBe('Update src/a.ts')
		expect(workspace.status()).toEqual([])
	})

	test('a staged file with an unstaged one', async () =>
	{
		const { workspace } = env
		workspace.write('src/new.ts')
		workspace.stage('src/new.ts')
		workspace.edit('src/a.ts')

		await workspace.commitRows(workspace.staged('src/new.ts'), workspace.changes('src/a.ts'))

		expect(workspace.message()).toBe(message('Update 2 files from src/', 'Update src/a.ts', 'Add src/new.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('a staged addition and a deletion of the same content are a move', async () =>
	{
		const { workspace } = env
		workspace.move('src/a.ts', 'lib/a.ts')
		workspace.stage('lib/a.ts')

		await workspace.commitRows(workspace.staged('lib/a.ts'), workspace.changes('src/a.ts'))

		expect(workspace.message()).toBe('Move src/a.ts to lib/a.ts')
		expect(workspace.status()).toEqual([])
	})
})
