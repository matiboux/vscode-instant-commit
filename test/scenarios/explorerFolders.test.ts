// Right-click > Instant Commit on folders in the file explorer, alone or selected
// along with files. VS Code passes the folders themselves.
import * as fs from 'node:fs'
import * as path from 'node:path'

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
			'Add modules/alpha/new.ts',
			'Delete modules/alpha/tool/one.ts',
		))
		expect(workspace.status()).toEqual([' M README.md'])
	})

	test('a folder moved to a neighbor, from their common parent', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitInExplorer('modules')

		expect(workspace.committed()).toEqual(TOOL_MOVED)
		expect(workspace.message()).toBe(TOOL_MOVE)
		expect(workspace.status()).toEqual([])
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
	test('both sides of an unstaged folder move', async () =>
	{
		const { workspace } = env
		workspace.move('modules/alpha/tool', 'modules/beta/tool')

		await workspace.commitInExplorer('modules/alpha', 'modules/beta')

		expect(workspace.message()).toBe(TOOL_MOVE)
		expect(workspace.status()).toEqual([])
	})

	test('a folder and a file', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		workspace.edit('README.md')

		await workspace.commitInExplorer('modules/alpha', 'README.md')

		expect(workspace.message()).toBe(message('Update 2 files', 'Update README.md', 'Update modules/alpha/index.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('a folder and a file inside of it, listed once', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')

		await workspace.commitInExplorer('modules/alpha', 'modules/alpha/index.ts')

		expect(workspace.message()).toBe('Update modules/alpha/index.ts')
	})

	test('a folder without changes is left out of the message', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')

		await workspace.commitInExplorer('modules/alpha', 'modules/beta')

		expect(workspace.message()).toBe('Update modules/alpha/index.ts')
	})

	test('an empty folder is left out of the commit', async () =>
	{
		const { workspace } = env
		workspace.edit('modules/alpha/index.ts')
		fs.mkdirSync(path.join(workspace.root, 'empty'))

		await workspace.commitInExplorer('modules/alpha', 'empty')

		expect(workspace.message()).toBe('Update modules/alpha/index.ts')
	})
})

test('a folder with so many files that the message exceeds the command line limits', async () =>
{
	const { workspace } = env
	const folder = `large/${'long-folder-name-'.repeat(8)}`
	for (let i = 0; i < 1000; i++)
	{
		workspace.write(`${folder}/file-${i}.ts`, `${i}`)
	}

	await workspace.commitInExplorer('large')

	expect(workspace.message().split('\n')[0]).toBe(`Add 1000 files from ${folder}/`)
	expect(workspace.message().length).toBeGreaterThan(131072)
	expect(workspace.status()).toEqual([])
})
