// Right-click > Instant Commit on folders in the file explorer, alone or selected
// along with files. VS Code passes the folders themselves.
import { ui } from '../support/vscode'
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

describe('one folder', () =>
{
	test('its modified, untracked and deleted files', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.remove('modules/alpha/tool/one.ts')
		workspace.write('modules/alpha/new.ts')
		workspace.edit('README.md')

		await workspace.commitInExplorer('modules/alpha')

		expect(workspace.message()).toBe(message(
			'Update 3 files from modules/alpha/',
			'Update modules/alpha/index.ts',
			'Delete modules/alpha/tool/one.ts',
			'Add modules/alpha/new.ts',
		))
		expect(workspace.status()).toEqual([' M README.md'])
	})

	test.each(['modules', 'modules/beta', 'modules/beta/tool'])('a staged folder move, from %s', async folder =>
	{
		const { workspace } = env
		workspace.stageMove('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitInExplorer(folder)

		expect(workspace.committed()).toEqual(TOOL_MOVED)
		expect(workspace.message()).toBe(TOOL_MOVE)
		expect(workspace.status()).toEqual([])
	})

	test('the destination of an unstaged folder move is an addition', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitInExplorer('modules/beta')

		expect(workspace.message()).toBe(message(
			'Add 2 files from modules/beta/tool/',
			'Add modules/beta/tool/one.ts',
			'Add modules/beta/tool/two.ts',
		))
		expect(workspace.status()).toEqual([' D modules/alpha/tool/one.ts', ' D modules/alpha/tool/two.ts'])
	})

	test('a folder without changes is reported, and nothing is committed', async () =>
	{
		const { workspace } = env

		await workspace.commitInExplorer('modules/alpha')

		expect(ui.notifications).toEqual(['Nothing to commit: the selected files have no changes.'])
		expect(workspace.git('log', '-1', '--format=%s').trim()).toBe('initial')
	})
})

describe('several folders, and folders with files', () =>
{
	test('a folder and a file', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.edit('README.md')

		await workspace.commitInExplorer('modules/alpha', 'README.md')

		expect(workspace.message()).toBe(message('Update 2 files', 'Update modules/alpha/index.ts', 'Update README.md'))
		expect(workspace.status()).toEqual([])
	})

	test('a folder and a file inside of it, listed once', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')

		await workspace.commitInExplorer('modules/alpha', 'modules/alpha/index.ts')

		expect(workspace.message()).toBe('Update modules/alpha/index.ts')
	})
})
