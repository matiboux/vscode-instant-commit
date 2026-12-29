import { findDeepestContaining, findSingleContaining, isPathInside } from '../../src/repositoryPath'

describe('isPathInside', () =>
{
	test('accepts the folder itself and its descendants', () =>
	{
		expect(isPathInside('/a/repo', '/a/repo')).toBe(true)
		expect(isPathInside('/a/repo', '/a/repo/src/file.ts')).toBe(true)
	})

	test('rejects siblings sharing a prefix and outside paths', () =>
	{
		expect(isPathInside('/a/repo', '/a/repo-other/file.ts')).toBe(false)
		expect(isPathInside('/a/repo', '/a/other/file.ts')).toBe(false)
		expect(isPathInside('/a/repo', '/a')).toBe(false)
	})
})

describe('findDeepestContaining', () =>
{
	const repos = ['/a/repo', '/a/repo/nested', '/a/repo-other']
	const find = (filePath: string) => findDeepestContaining(repos, repo => repo, filePath)

	test('prefers the nested repository', () =>
	{
		expect(find('/a/repo/nested/file.ts')).toBe('/a/repo/nested')
		expect(find('/a/repo/file.ts')).toBe('/a/repo')
	})

	test('does not match a sibling with a common prefix', () =>
	{
		expect(find('/a/repo-other/file.ts')).toBe('/a/repo-other')
		expect(find('/a/repo-x/file.ts')).toBeUndefined()
	})
})

describe('findSingleContaining', () =>
{
	const repos = ['/a/repo', '/b/repo']
	const find = (...filePaths: string[]) => findSingleContaining(repos, repo => repo, filePaths)

	test('finds the repository shared by all paths', () =>
	{
		expect(find('/a/repo/x', '/a/repo/y/z')).toEqual({ kind: 'found', item: '/a/repo' })
	})

	test('reports paths spread over several repositories', () =>
	{
		expect(find('/a/repo/x', '/b/repo/y')).toEqual({ kind: 'mixed' })
	})

	test('reports paths outside of every repository', () =>
	{
		expect(find('/a/repo/x', '/c/y')).toEqual({ kind: 'unmatched', filePath: '/c/y' })
	})

	test('returns nothing for no paths', () =>
	{
		expect(find()).toBeUndefined()
	})
})
