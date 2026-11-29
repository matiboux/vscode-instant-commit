import type { Change as GitChange } from '../src/api/git'
import { popChange } from '../src/selection'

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
