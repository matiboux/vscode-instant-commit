// Right-click > Instant Commit on group headers of the Source Control view
import { ui } from '../support/vscode'
import { message, useWorkspace, Workspace } from '../support/workspace'

const env = useWorkspace()

beforeEach(() =>
{
	env.workspace.commitFiles('README.md', 'src/a.ts', 'src/b.ts')
})

describe('"Staged Changes"', () =>
{
	test('commits what is staged, and only that', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.stage('src/a.ts')
		workspace.edit('src/a.ts')
		workspace.edit('src/b.ts')

		await workspace.commitGroups('index')

		expect(workspace.message()).toBe('Update src/a.ts')
		expect(workspace.status()).toEqual([' M src/a.ts', ' M src/b.ts'])
	})

	test('moves, additions and deletions', async () =>
	{
		const { workspace } = env
		workspace.stageMove('src/a.ts', 'lib/a.ts')
		workspace.remove('src/b.ts')
		workspace.write('docs/new.md')
		workspace.stage('src/b.ts', 'docs/new.md')

		await workspace.commitGroups('index')

		expect(workspace.message()).toBe(message(
			'Update 3 files',
			'Add docs/new.md',
			'Move src/a.ts to lib/a.ts',
			'Delete src/b.ts',
		))
		expect(workspace.status()).toEqual([])
	})

	test('an empty group is reported', async () =>
	{
		await env.workspace.commitGroups('index')

		expect(ui.errors).toEqual(['Nothing to instant commit.'])
	})
})

describe('"Changes"', () =>
{
	test('its menu entry says that all changes are committed', () =>
	{
		expect(env.workspace.groupMenuEntry('workingTree').title).toBe('Instant Commit All Changes')
		expect(env.workspace.groupMenuEntry('index').title).toBe('Instant Commit')
	})

	test('adds and commits every change', async () =>
	{
		const { workspace } = env
		workspace.edit('README.md')
		workspace.remove('src/a.ts')
		workspace.write('src/new.ts')

		await workspace.commitGroups('workingTree')

		expect(workspace.message()).toBe(message('Update 3 files', 'Update README.md', 'Delete src/a.ts', 'Add src/new.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('an unstaged move is a move', async () =>
	{
		const { workspace } = env
		workspace.move('src', 'lib')

		await workspace.commitGroups('workingTree')

		expect(workspace.message()).toBe(message('Move 2 files to lib/', 'Move src/a.ts to lib/a.ts', 'Move src/b.ts to lib/b.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('commits the staged changes along', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.stage('src/a.ts')
		workspace.edit('src/b.ts')

		await workspace.commitGroups('workingTree')

		expect(workspace.message()).toBe(message('Update 2 files from src/', 'Update src/a.ts', 'Update src/b.ts'))
		expect(workspace.status()).toEqual([])
	})

	test('both groups at once', async () =>
	{
		const { workspace } = env
		workspace.edit('src/a.ts')
		workspace.stage('src/a.ts')
		workspace.edit('src/b.ts')

		await workspace.commitGroups('index', 'workingTree')

		expect(workspace.message()).toBe(message('Update 2 files from src/', 'Update src/a.ts', 'Update src/b.ts'))
		expect(workspace.status()).toEqual([])
	})
})

describe('"Untracked Changes", shown with `git.untrackedChanges: separate`', () =>
{
	let workspace: Workspace

	beforeEach(() =>
	{
		workspace = new Workspace({ untrackedChanges: 'separate' })
		workspace.commitFiles('src/a.ts')
	})

	afterEach(() => workspace.dispose())

	test('commits the untracked files, leaving the other changes, staged or not', async () =>
	{
		workspace.write('src/staged.ts')
		workspace.stage('src/staged.ts')
		workspace.edit('src/a.ts')
		workspace.write('src/new.ts')

		await workspace.commitGroups('untracked')

		expect(workspace.message()).toBe('Add src/new.ts')
		expect(workspace.status()).toEqual([' M src/a.ts', 'A  src/staged.ts'])
	})

	test('a row of the group', async () =>
	{
		workspace.write('src/new.ts')

		await workspace.commitRows(workspace.untracked('src/new.ts'))

		expect(workspace.message()).toBe('Add src/new.ts')
		expect(workspace.status()).toEqual([])
	})
})

describe('settings', () =>
{
	test('the title gets the configured prefix, and can be confirmed', async () =>
	{
		const { workspace } = env
		ui.settings = { messagePrefix: 'chore: ', confirmMessage: true }
		workspace.edit('src/a.ts')

		await workspace.commitGroups('workingTree')

		expect(workspace.message()).toBe('chore: Update src/a.ts')
		expect(ui.notifications).toEqual(['Instant committed: chore: Update src/a.ts'])
	})
})

describe('a repository without any commit yet', () =>
{
	let workspace: Workspace

	beforeEach(() =>
	{
		workspace = new Workspace()
		workspace.write('a.ts')
		workspace.write('b.ts')
		workspace.stage('a.ts', 'b.ts')
	})

	afterEach(() => workspace.dispose())

	test('the staged group can be committed', async () =>
	{
		await workspace.commitGroups('index')

		expect(workspace.message()).toBe(message('Add 2 files', 'Add a.ts', 'Add b.ts'))
	})

	test('a single file can be committed, leaving the other staged', async () =>
	{
		await workspace.commitRows(workspace.staged('a.ts'))

		expect(workspace.message()).toBe('Add a.ts')
		expect(workspace.status()).toEqual(['A  b.ts'])
	})
})
