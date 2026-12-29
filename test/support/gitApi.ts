// The part of the API of the built-in Git extension that Instant Commit uses, backed by a real repository.
// It follows the implementation in `extensions/git` of VS Code, including its quirks:
// - `state` is built from `git status`, a renamed file being listed at its new path
// - `diffIndexWithHEAD` reports staged modifications and deletions as `MODIFIED` and `DELETED`,
//   and sets `renameUri` on every change
import * as path from 'node:path'

import { Status } from '../../src/api/git'
import { runGit, runGitWithInput } from './git'
import { Uri } from './vscode'

export interface FakeChange
{
	uri: Uri
	originalUri: Uri
	renameUri: Uri | undefined
	status: Status
}

// `git.untrackedChanges` setting of VS Code
export type UntrackedChanges = 'mixed' | 'separate'

export class FakeRepository
{
	readonly rootUri: Uri
	state =
	{
		indexChanges: [] as FakeChange[],
		workingTreeChanges: [] as FakeChange[],
		untrackedChanges: [] as FakeChange[],
	}

	constructor(private readonly root: string, private readonly untracked: UntrackedChanges = 'mixed')
	{
		this.rootUri = Uri.file(root)
		this.refresh()
	}

	private uri(relativePath: string)
	{
		return Uri.file(path.join(this.root, relativePath))
	}

	private change(status: Status, from: string, to?: string): FakeChange
	{
		const originalUri = this.uri(from)
		const renameUri = to === undefined ? undefined : this.uri(to)
		return { uri: renameUri ?? originalUri, originalUri, renameUri, status }
	}

	refresh()
	{
		const state = { indexChanges: [] as FakeChange[], workingTreeChanges: [] as FakeChange[], untrackedChanges: [] as FakeChange[] }
		const indexStatuses: Record<string, Status> = { M: Status.INDEX_MODIFIED, A: Status.INDEX_ADDED, D: Status.INDEX_DELETED, R: Status.INDEX_RENAMED, C: Status.INDEX_COPIED }
		const workingTreeStatuses: Record<string, Status> = { M: Status.MODIFIED, D: Status.DELETED, A: Status.INTENT_TO_ADD, R: Status.INTENT_TO_RENAME, T: Status.TYPE_CHANGED }

		const fields = runGit(this.root, 'status', '-z', '-uall').split('\0')
		while (fields.length > 1)
		{
			const field = fields.shift() as string
			const [x, y] = field
			let from = field.slice(3)
			let to: string | undefined
			if (x === 'R' || x === 'C' || y === 'R')
			{
				to = from
				from = fields.shift() as string
			}

			if (x === '?')
			{
				const group = this.untracked === 'mixed' ? state.workingTreeChanges : state.untrackedChanges
				group.push(this.change(Status.UNTRACKED, from))
				continue
			}

			if (x in indexStatuses)
			{
				const renamed = x === 'R' || x === 'C'
				state.indexChanges.push(this.change(indexStatuses[x], from, renamed ? to : undefined))
			}
			if (y in workingTreeStatuses)
			{
				state.workingTreeChanges.push(this.change(workingTreeStatuses[y], from, to))
			}
		}

		this.state = state
	}

	async status()
	{
		this.refresh()
	}

	async diffIndexWithHEAD(): Promise<FakeChange[]>
	{
		const fields = runGit(this.root, 'diff', '--name-status', '-z', '--diff-filter=ADMR', '--cached', '--').split('\0')
		const statuses: Record<string, Status> = { A: Status.INDEX_ADDED, M: Status.MODIFIED, D: Status.DELETED, R: Status.INDEX_RENAMED }
		const changes: FakeChange[] = []
		while (fields.length > 1)
		{
			const letter = (fields.shift() as string)[0]
			const originalUri = this.uri(fields.shift() as string)
			const uri = letter === 'R' ? this.uri(fields.shift() as string) : originalUri
			changes.push({ uri, originalUri, renameUri: uri, status: statuses[letter] })
		}
		return changes
	}

	async add(filePaths: string[])
	{
		runGit(this.root, 'add', '-A', '--', ...filePaths)
		this.refresh()
	}

	async commit(message: string)
	{
		runGitWithInput(this.root, message, 'commit', '-q', '--file', '-')
		this.refresh()
	}
}
