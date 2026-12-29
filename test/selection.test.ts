import type { Change as GitChange } from '../src/api/git'
import { popChange, popChanges } from '../src/selection'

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
