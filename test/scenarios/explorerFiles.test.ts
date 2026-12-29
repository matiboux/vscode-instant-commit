// Right-click > Instant Commit on one or more files in the file explorer
import { ui } from '../support/vscode'
import { message, useWorkspace } from '../support/workspace'

const env = useWorkspace()

beforeEach(() =>
{
	env.workspace.write('.gitignore', '*.log\n')
	env.workspace.stage('.gitignore')
	env.workspace.commitFiles('README.md', 'src/a.ts', 'src/b.ts', 'src/c.ts')
})

test('one modified file', async () =>
{
	const { workspace } = env
	workspace.edit('src/a.ts')

	await workspace.commitInExplorer('src/a.ts')

	expect(workspace.message()).toBe('Update src/a.ts')
	expect(workspace.status()).toEqual([])
})

test('one file with staged and unstaged edits is committed whole', async () =>
{
	const { workspace } = env
	workspace.edit('src/a.ts')
	workspace.stage('src/a.ts')
	workspace.edit('src/a.ts')

	await workspace.commitInExplorer('src/a.ts')

	expect(workspace.message()).toBe('Update src/a.ts')
	expect(workspace.status()).toEqual([])
})

test('several files, leaving the others alone', async () =>
{
	const { workspace } = env
	workspace.edit('src/a.ts')
	workspace.write('src/new.ts')
	workspace.edit('src/b.ts')

	await workspace.commitInExplorer('src/a.ts', 'src/new.ts')

	expect(workspace.message()).toBe(message('Update 2 files from src/', 'Update src/a.ts', 'Add src/new.ts'))
	expect(workspace.status()).toEqual([' M src/b.ts'])
})

test('the new file of a staged move', async () =>
{
	const { workspace } = env
	workspace.stageMove('src/a.ts', 'lib/a.ts')

	await workspace.commitInExplorer('lib/a.ts')

	expect(workspace.committed()).toEqual(['R src/a.ts lib/a.ts'])
	expect(workspace.message()).toBe('Move src/a.ts to lib/a.ts')
	expect(workspace.status()).toEqual([])
})

test('the new file of an unstaged move is an addition', async () =>
{
	const { workspace } = env
	workspace.move('src/a.ts', 'lib/a.ts')

	await workspace.commitInExplorer('lib/a.ts')

	expect(workspace.message()).toBe('Add lib/a.ts')
	expect(workspace.status()).toEqual([' D src/a.ts'])
})

test('a file without changes is reported, and nothing is committed', async () =>
{
	const { workspace } = env

	await workspace.commitInExplorer('src/a.ts')

	expect(ui.notifications).toEqual(['Nothing to commit: the selected files have no changes.'])
	expect(workspace.git('log', '-1', '--format=%s').trim()).toBe('initial')
})

test('a file without changes is left out of the message', async () =>
{
	const { workspace } = env
	workspace.edit('src/a.ts')

	await workspace.commitInExplorer('src/a.ts', 'src/b.ts')

	expect(workspace.message()).toBe('Update src/a.ts')
})

test('an ignored file is left out of the commit', async () =>
{
	const { workspace } = env
	workspace.edit('src/a.ts')
	workspace.write('src/debug.log')

	await workspace.commitInExplorer('src/a.ts', 'src/debug.log')

	expect(workspace.message()).toBe('Update src/a.ts')
})

test('only an ignored file is nothing to commit', async () =>
{
	const { workspace } = env
	workspace.write('src/debug.log')

	await workspace.commitInExplorer('src/debug.log')

	expect(ui.errors).toEqual([])
	expect(ui.notifications).toEqual(['Nothing to commit: the selected files have no changes.'])
})
