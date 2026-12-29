import * as fs from 'node:fs'
import * as path from 'node:path'

const { contributes } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'))

// The commands act on what was right-clicked: they have nothing to act on from the command palette
test('every command is hidden from the command palette', () =>
{
	const commands = contributes.commands.map(({ command }: { command: string }) => command)

	expect(contributes.menus.commandPalette).toEqual(commands.map((command: string) => ({ command, when: 'false' })))
})
