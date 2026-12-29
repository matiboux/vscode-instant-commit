# Instant Commit extension for VS Code

[![CI](https://github.com/matiboux/vscode-instant-commit/actions/workflows/ci.yml/badge.svg)](https://github.com/matiboux/vscode-instant-commit/actions/workflows/ci.yml)
[![Publish](https://github.com/matiboux/vscode-instant-commit/actions/workflows/publish.yml/badge.svg)](https://github.com/matiboux/vscode-instant-commit/actions/workflows/publish.yml)

Instant commit your changes with a single click, auto generating a commit message for you.


## How to use the extension?

With the extension installed and enabled, in the source control tab, you can instant commit your changes by right-cliking and selecting "Instant Commit" on:
- Individual files (one or more selected files)
- Individual folders (one or more selected folders)
- Source control groups

Only Git is officially supported for now as source control.


## Commit messages

The message is generated from the committed files:

- One file: `Update src/a.ts`, `Add src/new.ts`, `Delete src/old.ts`, `Rename src/b.ts` or `Move src/a.ts to lib/a.ts`
- Several files: a title such as `Update 3 files from src/` or `Move 2 files to lib/`, followed by one line per file

The message describes what Git commits: selecting both the old and the new path of a moved file gives a move, staged or not. Selecting only one side commits only that addition or deletion.

Instant committing individual files or folders commits only those files and leaves your other staged changes staged.
Instant committing the Staged Changes group commits what is staged.
**Instant Commit All Changes**, on the Changes group, commits all your changes, including the staged ones.

During a merge or a cherry-pick, individual files and folders cannot be committed: commit a group to conclude it.


## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `instantCommit.messagePrefix` | `""` | Text prepended to the commit title, e.g. `chore: `. Include the trailing space yourself. |
| `instantCommit.confirmMessage` | `false` | Show the generated title in an input box to edit it, or cancel with Escape, before committing. |


## Undo

The notification shown after a commit has an **Undo** button. It runs a soft reset, so the changes of the commit are back in the index.
It does nothing if you have made another commit in the meantime, and it cannot undo the first commit of a repository.


## License

Copyright (c) 2022-2026 [Matiboux](https://github.com/matiboux) ([matiboux.me](https://matiboux.me))

Licensed under the [MIT License](https://opensource.org/license/MIT). You can see a copy in the [LICENSE](LICENSE) file.
