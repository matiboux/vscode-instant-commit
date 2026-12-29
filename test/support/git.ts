import { execFileSync } from 'node:child_process'

// Keep the settings of the machine running the tests out of them,
// including for the Git commands run by the extension
process.env.GIT_CONFIG_GLOBAL = '/dev/null'
process.env.GIT_CONFIG_NOSYSTEM = '1'

export function runGit(root: string, ...args: string[])
{
	return runGitWithInput(root, undefined, ...args)
}

export function runGitWithInput(root: string, input: string | undefined, ...args: string[])
{
	return execFileSync('git', args, {
		cwd: root,
		encoding: 'utf8',
		input,
		env: { ...process.env, GIT_LITERAL_PATHSPECS: '1' },
	})
}
