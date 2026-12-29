// Right-click > Instant Commit while Git is in the middle of a merge or a cherry-pick
import { ui } from '../support/vscode'
import { useWorkspace } from '../support/workspace'

const env = useWorkspace()

// Both branches change `a.ts`: stop on the conflict, then resolve it
function stopOnConflict(operation: 'merge' | 'cherry-pick')
{
	const { workspace } = env
	workspace.commitFiles('a.ts', 'b.ts', 'c.ts')
	const main = workspace.git('branch', '--show-current').trim()

	workspace.git('checkout', '-q', '-b', 'other')
	workspace.write('a.ts', 'theirs\n')
	workspace.edit('b.ts')
	workspace.stage('a.ts', 'b.ts')
	workspace.git('commit', '-q', '-m', 'theirs')

	workspace.git('checkout', '-q', main)
	workspace.write('a.ts', 'ours\n')
	workspace.stage('a.ts')
	workspace.git('commit', '-q', '-m', 'ours')

	expect(() => workspace.git(operation, 'other')).toThrow()
	workspace.write('a.ts', 'resolved\n')
	workspace.stage('a.ts')
	workspace.edit('c.ts')
}

describe.each(['merge', 'cherry-pick'] as const)('during a %s', operation =>
{
	test.each(
	[
		['a file in the Source Control view', () => env.workspace.commitRows(env.workspace.changes('c.ts'))],
		['a file in the explorer', () => env.workspace.commitInExplorer('c.ts')],
	])('%s is refused, leaving everything as it was', async (_label, commit) =>
	{
		const { workspace } = env
		stopOnConflict(operation)
		const head = workspace.git('rev-parse', 'HEAD')
		const status = workspace.status()

		await commit()

		expect(ui.errors).toEqual([`Instant commit failed: Selected files cannot be committed during a ${operation}. Commit the Staged Changes group to conclude it.`])
		expect(workspace.git('rev-parse', 'HEAD')).toBe(head)
		expect(workspace.status()).toEqual(status)
	})

	test('the Staged Changes group concludes it with all its changes', async () =>
	{
		const { workspace } = env
		stopOnConflict(operation)

		await workspace.commitGroups('index')

		expect(workspace.git('show', 'HEAD:a.ts')).toBe('resolved\n')
		expect(workspace.git('show', 'HEAD:b.ts')).toContain('edited')
		expect(workspace.status()).toEqual([' M c.ts'])
		expect(workspace.git('log', '-1', '--format=%p').trim().split(' ')).toHaveLength(operation === 'merge' ? 2 : 1)
	})
})
