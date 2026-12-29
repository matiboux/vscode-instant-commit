import type { Change as GitChange } from '../../src/api/git'
import { popChange, popChanges, popSelections } from '../../src/selection'

function change(path: string)
{
	return { uri: { path } } as unknown as GitChange
}

describe('popChange', () =>
{
	test('without hint, prefers the working tree and drops the staged copy', () =>
	{
		const staged = [change('/r/a')]
		const changed = [change('/r/a')]
		const picked = popChange(staged, changed, '/r/a')

		expect(picked?.[1]).toBe('workingTree')
		expect(staged).toHaveLength(0)
		expect(changed).toHaveLength(0)
	})

	test('without hint, falls back to the staged change', () =>
	{
		const staged = [change('/r/a')]
		const picked = popChange(staged, [], '/r/a')

		expect(picked?.[1]).toBe('index')
		expect(staged).toHaveLength(0)
	})

	test('with the index hint, keeps the working tree copy untouched', () =>
	{
		const staged = [change('/r/a')]
		const changed = [change('/r/a')]
		const picked = popChange(staged, changed, '/r/a', 'index')

		expect(picked?.[1]).toBe('index')
		expect(staged).toHaveLength(0)
		expect(changed).toHaveLength(1)
	})

	test('with the index hint, falls back to the working tree', () =>
	{
		const changed = [change('/r/a')]
		expect(popChange([], changed, '/r/a', 'index')?.[1]).toBe('workingTree')
	})

	test('returns nothing for an unknown path', () =>
	{
		expect(popChange([change('/r/a')], [change('/r/b')], '/r/c')).toBeUndefined()
	})

	test('does not pick the same change twice', () =>
	{
		const changed = [change('/r/a')]
		expect(popChange([], changed, '/r/a')).toBeDefined()
		expect(popChange([], changed, '/r/a')).toBeUndefined()
	})
})

describe('popChanges', () =>
{
	test('a folder stands for every change under it, including deleted files', () =>
	{
		const staged = [change('/r/config/dev/.gitignore'), change('/r/config/staging/.gitignore'), change('/r/other')]
		const picked = popChanges(staged, [], '/r/config')

		expect(picked).toHaveLength(2)
		expect(staged).toHaveLength(1)
	})

	test('with the index hint, a folder leaves unstaged changes alone', () =>
	{
		const staged = [change('/r/dir/a')]
		const changed = [change('/r/dir/a'), change('/r/dir/b')]
		const picked = popChanges(staged, changed, '/r/dir', 'index')

		expect(picked.map(([, source]) => source)).toEqual(['index'])
		expect(changed).toHaveLength(2)
	})

	test('a folder does not match a sibling sharing its name prefix', () =>
	{
		expect(popChanges([change('/r/config-old/a')], [], '/r/config')).toHaveLength(0)
	})

	test('an exact file match wins', () =>
	{
		expect(popChanges([change('/r/a')], [], '/r/a')).toHaveLength(1)
	})
})

describe('popSelections', () =>
{
	test('both rows of a file give one whole file change, in either order', () =>
	{
		const rows = [{ path: '/r/a', sourceHint: 'index' }, { path: '/r/a', sourceHint: 'workingTree' }] as const

		for (const selections of [[rows[0], rows[1]], [rows[1], rows[0]]])
		{
			const { picked, unmatched } = popSelections([change('/r/a')], [change('/r/a')], selections)

			expect(picked.map(([, source]) => source)).toEqual(['workingTree'])
			expect(unmatched).toEqual([])
		}
	})

	test('a file selected along with its folder is not listed again', () =>
	{
		const { picked, unmatched } = popSelections([], [change('/r/dir/a')], [{ path: '/r/dir' }, { path: '/r/dir/a' }])

		expect(picked).toHaveLength(1)
		expect(unmatched).toEqual([])
	})

	test('a path without any change is reported once', () =>
	{
		const { picked, unmatched } = popSelections([], [], [{ path: '/r/a' }, { path: '/r/a' }])

		expect(picked).toEqual([])
		expect(unmatched).toEqual(['/r/a'])
	})
})
