// A workspace opened in VS Code: a real Git repository, and the ways a user can
// run "Instant Commit" on it.
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { activate } from '../../src/extension'
import { runGit } from './git'
import { FakeRepository, type UntrackedChanges } from './gitApi'
import { registeredCommands, Uri, ui } from './vscode'

// Source control groups, and the `resourceGroupType` of their rows
const GROUP_TYPES = { index: 1, workingTree: 2, untracked: 3 } as const

export type Group = keyof typeof GROUP_TYPES

export interface Row
{
	resourceUri: Uri
	resourceGroupType: number
}

const { contributes } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8')) as
{
	contributes:
	{
		commands: { command: string, title: string }[]
		menus: { 'scm/resourceGroup/context': { command: string, when: string }[] }
	}
}

// Distinct contents, long enough for Git to tell apart the files it compares to detect renames
export function contentOf(name: string)
{
	return Array.from({ length: 10 }, (_, line) => `${name} line ${line}\n`).join('')
}

export class Workspace
{
	readonly root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'instant-commit-test-')))
	private repository: FakeRepository | undefined

	constructor(private readonly options: { untrackedChanges?: UntrackedChanges } = {})
	{
		ui.reset()
		this.git('init', '-q')
		this.git('config', 'user.email', 'test@example.com')
		this.git('config', 'user.name', 'Test')
		this.git('config', 'commit.gpgsign', 'false')
		activate({ subscriptions: [] } as never)
	}

	dispose()
	{
		fs.rmSync(this.root, { recursive: true, force: true })
	}

	git(...args: string[])
	{
		return runGit(this.root, ...args)
	}

	// -- Files

	write(file: string, content = contentOf(file))
	{
		fs.mkdirSync(path.dirname(path.join(this.root, file)), { recursive: true })
		fs.writeFileSync(path.join(this.root, file), content)
	}

	// Change a file while keeping it similar enough to still be recognised if it was renamed
	edit(file: string)
	{
		fs.appendFileSync(path.join(this.root, file), 'edited\n')
	}

	read(file: string)
	{
		return fs.readFileSync(path.join(this.root, file), 'utf8')
	}

	remove(file: string)
	{
		fs.rmSync(path.join(this.root, file), { recursive: true })
	}

	// Move a file or folder without telling Git, like a drag and drop in the explorer
	move(from: string, to: string)
	{
		fs.mkdirSync(path.dirname(path.join(this.root, to)), { recursive: true })
		fs.renameSync(path.join(this.root, from), path.join(this.root, to))
	}

	// Move and stage, like `git mv`
	stageMove(from: string, to: string)
	{
		this.move(from, to)
		this.stage(from, to)
	}

	stage(...files: string[])
	{
		this.git('add', '-A', '--', ...files)
	}

	// Start from a repository which already has these files committed
	commitFiles(...files: string[])
	{
		for (const file of files)
		{
			this.write(file)
		}
		this.stage(...files)
		this.git('commit', '-q', '-m', 'initial')
	}

	// -- What the user sees in the Source Control view

	private get api()
	{
		this.repository ??= new FakeRepository(this.root, this.options.untrackedChanges)
		this.repository.refresh()
		ui.repositories = [this.repository]
		return this.repository
	}

	private rowsOf(group: Group): Row[]
	{
		const { state } = this.api
		const changes = { index: state.indexChanges, workingTree: state.workingTreeChanges, untracked: state.untrackedChanges }[group]
		return changes.map(change => ({ resourceUri: change.uri, resourceGroupType: GROUP_TYPES[group] }))
	}

	// Selecting a file picks its row, selecting a folder picks every row under it (tree view)
	private rows(group: Group, selected: string[]): Row[]
	{
		return selected.flatMap(selection =>
		{
			const target = path.join(this.root, selection)
			const rows = this.rowsOf(group).filter(row => row.resourceUri.path === target || row.resourceUri.path.startsWith(`${target}/`))
			if (rows.length === 0)
			{
				throw new Error(`Nothing to select for '${selection}' in the ${group} group`)
			}
			return rows
		})
	}

	staged(...selected: string[])
	{
		return this.rows('index', selected)
	}

	changes(...selected: string[])
	{
		return this.rows('workingTree', selected)
	}

	untracked(...selected: string[])
	{
		return this.rows('untracked', selected)
	}

	// -- Right-click > Instant Commit

	private async run(command: string, ...args: unknown[])
	{
		const handler = registeredCommands.get(command)
		if (!handler)
		{
			throw new Error(`Command not registered: ${command}`)
		}
		await handler(...args)
	}

	// On files and folders selected in the Source Control view
	async commitRows(...selections: Row[][])
	{
		await this.run('instantCommit.states', ...selections.flat())
	}

	// The entry VS Code shows in the menu of a group header, as declared in package.json
	groupMenuEntry(group: Group)
	{
		const entry = contributes.menus['scm/resourceGroup/context'].find(({ when }) =>
		{
			const [, operator, value] = when.split(' ')
			return (value === group) === (operator === '==')
		})
		const command = contributes.commands.find(({ command }) => command === entry?.command)
		if (!command)
		{
			throw new Error(`No menu entry on the header of the ${group} group`)
		}
		return command
	}

	// On the header of one or more groups of the Source Control view
	async commitGroups(...groups: Group[])
	{
		const resourceGroups = groups.map(id => ({ id, resourceStates: this.rowsOf(id) }))
		// The menu of the first header is the one right-clicked
		await this.run(this.groupMenuEntry(groups[0]).command, ...resourceGroups)
	}

	// On files and folders selected in the file explorer
	async commitInExplorer(...selected: string[])
	{
		this.api
		const uris = selected.map(selection => Uri.file(path.join(this.root, selection)))
		await this.run('instantCommit.explorer', uris[0], uris)
	}

	// -- Outcome

	// Message of the commit that was just made
	message()
	{
		if (ui.errors.length > 0)
		{
			throw new Error(`Instant commit reported: ${ui.errors.join(', ')}`)
		}
		return this.git('log', '-1', '--format=%B').trimEnd()
	}

	// What the last commit changed, renames included
	committed()
	{
		return this.git('show', '-M', '--name-status', '--format=', 'HEAD').split('\n').filter(Boolean).map(line => line.replace(/^R\d+/, 'R').replace(/\t/g, ' ')).sort()
	}

	// What is left to commit
	status()
	{
		return this.git('status', '--porcelain', '-uall').split('\n').filter(Boolean).sort()
	}
}

// Lines of a commit message: its title, a blank line, then one line per file
export function message(title: string, ...files: string[])
{
	return [title, '', ...files].join('\n')
}

// A fresh workspace for each test of the file
export function useWorkspace(options?: { untrackedChanges?: UntrackedChanges })
{
	const holder = {} as { workspace: Workspace }
	beforeEach(() =>
	{
		holder.workspace = new Workspace(options)
	})
	afterEach(() => holder.workspace.dispose())
	return holder
}
