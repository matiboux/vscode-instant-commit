// Stand-in for the `vscode` module, which only exists inside VS Code.
// It records what the extension shows to the user, and exposes the commands it registers.
import type { FakeRepository } from './gitApi'

export class Uri
{
	private constructor(readonly path: string) {}

	static file(filePath: string)
	{
		return new Uri(filePath)
	}

	get fsPath()
	{
		return this.path
	}
}

export const ui =
{
	errors: [] as string[],
	notifications: [] as string[],
	settings: {} as Record<string, unknown>,
	repositories: [] as FakeRepository[],

	reset()
	{
		this.errors = []
		this.notifications = []
		this.settings = {}
		this.repositories = []
	},
}

export const registeredCommands = new Map<string, (...args: unknown[]) => Promise<void>>()

export const commands =
{
	registerCommand(id: string, handler: (...args: unknown[]) => Promise<void>)
	{
		registeredCommands.set(id, handler)
		return { dispose: () => registeredCommands.delete(id) }
	},
}

export const window =
{
	createOutputChannel: () => ({ appendLine: () => {}, dispose: () => {} }),
	showErrorMessage: async (message: string) =>
	{
		ui.errors.push(message)
		return undefined
	},
	showInformationMessage: async (message: string) =>
	{
		ui.notifications.push(message)
		return undefined
	},
	showInputBox: async (options: { value: string }) => options.value,
}

export const workspace =
{
	getConfiguration: () =>
	({
		get: <T>(key: string, fallback: T) => (ui.settings[key] as T | undefined) ?? fallback,
	}),
}

export const extensions =
{
	getExtension: () => ({ exports: { getAPI: () => ({ repositories: ui.repositories }) } }),
}
