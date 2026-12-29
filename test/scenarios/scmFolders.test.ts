// Right-click > Instant Commit on folders in the Source Control view (tree view),
// alone or selected along with files. VS Code passes the rows under each folder.
import { message, useWorkspace } from '../support/workspace'

const env = useWorkspace()

beforeEach(() =>
{
	env.workspace.commitFiles(
		'README.md',
		'modules/alpha/tool/one.ts',
		'modules/alpha/tool/two.ts',
		'modules/alpha/index.ts',
		'modules/beta/index.ts',
	)
})

const TOOL_MOVE = message(
	'Move 2 files to modules/beta/tool/',
	'Move modules/alpha/tool/one.ts to modules/beta/tool/one.ts',
	'Move modules/alpha/tool/two.ts to modules/beta/tool/two.ts',
)

const TOOL_MOVED =
[
	'R modules/alpha/tool/one.ts modules/beta/tool/one.ts',
	'R modules/alpha/tool/two.ts modules/beta/tool/two.ts',
]

describe('folders under "Changes"', () =>
{
	test('a folder stands for its modified, untracked and deleted files', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.remove('modules/alpha/tool/one.ts')
		workspace.write('modules/alpha/new.ts')
		workspace.edit('README.md')

		await workspace.commitRows(workspace.changes('modules/alpha'))

		expect(workspace.message()).toBe(message(
			'Update 3 files from modules/alpha/',
			'Update modules/alpha/index.ts',
			'Add modules/alpha/new.ts',
			'Delete modules/alpha/tool/one.ts',
		))
		expect(workspace.status()).toEqual([' M README.md'])
	})

	test('a deleted folder', async () =>
	{
		const { workspace } = env
		workspace.remove('modules/alpha/tool')

		await workspace.commitRows(workspace.changes('modules/alpha/tool'))

		expect(workspace.message()).toBe(message(
			'Delete 2 files from modules/alpha/tool/',
			'Delete modules/alpha/tool/one.ts',
			'Delete modules/alpha/tool/two.ts',
		))
		expect(workspace.status()).toEqual([])
	})

	test('a folder moved to a neighbor, from their common parent', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitRows(workspace.changes('modules'))

		expect(workspace.committed()).toEqual(TOOL_MOVED)
		expect(workspace.message()).toBe(TOOL_MOVE)
		expect(workspace.status()).toEqual([])
	})

	test('a folder moved to a neighbor, from both folders', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitRows(workspace.changes('modules/alpha/tool', 'modules/beta/tool'))

		expect(workspace.message()).toBe(TOOL_MOVE)
		expect(workspace.status()).toEqual([])
	})

	test('only the destination of a moved folder is an addition', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitRows(workspace.changes('modules/beta'))

		expect(workspace.message()).toBe(message(
			'Add 2 files from modules/beta/tool/',
			'Add modules/beta/tool/one.ts',
			'Add modules/beta/tool/two.ts',
		))
		expect(workspace.status()).toEqual([' D modules/alpha/tool/one.ts', ' D modules/alpha/tool/two.ts'])
	})

	test('only the source of a moved folder is a deletion', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitRows(workspace.changes('modules/alpha'))

		expect(workspace.message()).toBe(message(
			'Delete 2 files from modules/alpha/tool/',
			'Delete modules/alpha/tool/one.ts',
			'Delete modules/alpha/tool/two.ts',
		))
		expect(workspace.status()).toEqual(['?? modules/beta/tool/one.ts', '?? modules/beta/tool/two.ts'])
	})
})

describe('folders under "Staged Changes"', () =>
{
	test('a folder leaves its unstaged files alone', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.stage('modules/alpha/index.ts')
		workspace.edit('modules/alpha/index.ts')
		workspace.edit('modules/alpha/tool/one.ts')

		await workspace.commitRows(workspace.staged('modules/alpha'))

		expect(workspace.message()).toBe('Update modules/alpha/index.ts')
		expect(workspace.status()).toEqual([' M modules/alpha/index.ts', ' M modules/alpha/tool/one.ts'])
	})

	test('a deleted folder', async () =>
	{
		const { workspace } = env
		workspace.remove('modules/alpha/tool')
		workspace.stage('modules/alpha/tool')

		await workspace.commitRows(workspace.staged('modules/alpha/tool'))

		expect(workspace.message()).toBe(message(
			'Delete 2 files from modules/alpha/tool/',
			'Delete modules/alpha/tool/one.ts',
			'Delete modules/alpha/tool/two.ts',
		))
		expect(workspace.status()).toEqual([])
	})

	test.each(['modules', 'modules/beta', 'modules/beta/tool'])('a folder moved to a neighbor, from %s', async folder =>
	{
		const { workspace } = env
		workspace.stageMove('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitRows(workspace.staged(folder))

		expect(workspace.committed()).toEqual(TOOL_MOVED)
		expect(workspace.message()).toBe(TOOL_MOVE)
		expect(workspace.status()).toEqual([])
	})

	test('a renamed folder', async () =>
	{
		const { workspace } = env
		workspace.stageMove('modules/alpha/tool', 'modules/alpha/kit')

		await workspace.commitRows(workspace.staged('modules/alpha/kit'))

		expect(workspace.message()).toBe(message(
			'Move 2 files to modules/alpha/kit/',
			'Move modules/alpha/tool/one.ts to modules/alpha/kit/one.ts',
			'Move modules/alpha/tool/two.ts to modules/alpha/kit/two.ts',
		))
		expect(workspace.status()).toEqual([])
	})

	test('the destination of a move leaves other staged changes staged', async () =>
	{
		const { workspace } = env
		workspace.stageMove('modules/alpha/tool', 'modules/beta/tool')
		workspace.edit('README.md')
		workspace.stage('README.md')

		await workspace.commitRows(workspace.staged('modules/beta'))

		expect(workspace.committed()).toEqual(TOOL_MOVED)
		expect(workspace.status()).toEqual(['M  README.md'])
	})
})

describe('several folders, and folders with files', () =>
{
	test('two folders', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.edit('modules/beta/index.ts')
		workspace.edit('README.md')

		await workspace.commitRows(workspace.changes('modules/alpha', 'modules/beta'))

		expect(workspace.message()).toBe(message(
			'Update 2 files from modules/',
			'Update modules/alpha/index.ts',
			'Update modules/beta/index.ts',
		))
		expect(workspace.status()).toEqual([' M README.md'])
	})

	test('a folder and a file outside of it', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.edit('README.md')

		await workspace.commitRows(workspace.changes('modules/alpha', 'README.md'))

		expect(workspace.message()).toBe(message('Update 2 files', 'Update README.md', 'Update modules/alpha/index.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('a folder and a file inside of it, listed once', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')

		await workspace.commitRows(workspace.changes('modules/alpha', 'modules/alpha/index.ts'))

		expect(workspace.message()).toBe('Update modules/alpha/index.ts')
		expect(workspace.status()).toEqual([])
	})

	test('a staged moved folder and an unstaged file', async () =>
	{
		const { workspace } = env
		workspace.stageMove('modules/alpha/tool', 'modules/beta/tool')
		workspace.edit('README.md')

		await workspace.commitRows(workspace.staged('modules/beta'), workspace.changes('README.md'))

		expect(workspace.message()).toBe(message(
			'Update 3 files',
			'Update README.md',
			'Move modules/alpha/tool/one.ts to modules/beta/tool/one.ts',
			'Move modules/alpha/tool/two.ts to modules/beta/tool/two.ts',
		))
		expect(workspace.status()).toEqual([])
	})

	test('a folder moved out, and the file that was left of the source folder', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')
		workspace.edit('modules/alpha/index.ts')

		await workspace.commitRows(workspace.changes('modules/beta/tool', 'modules/alpha/tool'), workspace.changes('modules/alpha/index.ts'))

		expect(workspace.message()).toBe(message(
			'Update 3 files from modules/',
			'Update modules/alpha/index.ts',
			'Move modules/alpha/tool/one.ts to modules/beta/tool/one.ts',
			'Move modules/alpha/tool/two.ts to modules/beta/tool/two.ts',
		))
		expect(workspace.status()).toEqual([])
	})
})

test('moved files with identical contents are moves', async () =>
{
	const { workspace } = env
	workspace.write('old/a/__init__.py', '')
	workspace.write('old/b/__init__.py', '')
	workspace.stage('old')
	workspace.git('commit', '-q', '-m', 'add packages')
	workspace.move('old', 'new')

	await workspace.commitRows(workspace.changes('old', 'new'))

	expect(workspace.message()).toBe(message(
		'Move 2 files to new/',
		'Move old/a/__init__.py to new/a/__init__.py',
		'Move old/b/__init__.py to new/b/__init__.py',
	))
	expect(workspace.status()).toEqual([])
})
