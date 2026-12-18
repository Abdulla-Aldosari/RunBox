<!-- LOGO_START -->
<p align="center">
  <img src="https://raw.githubusercontent.com/Abdulla-Aldosari/RunBox/refs/heads/main/media/icon.png" width="80" alt="RunBox icon" />
</p>
<!-- LOGO_END -->

<div align="center">

# RunBox

**Your terminal command library inside VS Code: store, organize, and launch your everyday commands in one click, with reusable variables, favorites, automatic shell matching, and AI that writes and explains commands for you.**

[![VS Code Marketplace](https://badgen.net/vs-marketplace/v/Abdulla-Aldosari.runbox?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=Abdulla-Aldosari.runbox)
[![Open VSX](https://img.shields.io/open-vsx/v/Abdulla-Aldosari/runbox?label=Open%20VSX)](https://open-vsx.org/extension/Abdulla-Aldosari/runbox)

</div>

![RunBox Overview](docs/images/hero-screenshot.png)

RunBox gives you a central panel inside VS Code for the terminal commands you use again and again. Store them once, organize them by category and group, fill in their changing parts with variables, and run them in the right shell and folder with a single click, in every project you open.

## Why RunBox?

- **Stop retyping and hunting for commands.** Long or rarely used commands live in one organized place instead of your shell history, notes, or browser tabs.
- **One template, many values.** `${variableName}` placeholders turn a command into a reusable template, and the values you enter can be remembered per project or globally.
- **The right shell, every time.** Tag a command with the shell it was written for, and RunBox pre-selects a matching terminal profile when you run it.
- **AI when you need it.** Generate a complete set of commands from a plain-language description, or get any command explained, using your own API key from one of 8 providers.

## Key Features

### 📂 Categories & Groups

Organize commands into **categories** and **groups** (for example, MySQL → Setup, Build, Deploy). Create, rename, and delete both. Filter the command table by category and group, toggle visible columns, and drag rows to reorder them within a group.

Names can be up to 40 characters, use letters, numbers, spaces, and `- _ . & + # / ( ) :`, and must be unique among categories, and among the groups of a category.

![Categories & Groups](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/categorized-command-management.gif)

#### Show or Hide Action Buttons

Open **Columns** in the Commands tab to choose which optional buttons appear in the **Actions** column: **Favorite**, **Insert**, **Copy**, and **Explain**. Hide the ones you do not use to give the Template column more room. **Run** is always shown, and so are **Edit** and **Delete** where they apply. The choice applies to the Commands, Favorites, Recent, and Search tabs, and is remembered the next time you open the panel.

![Show or Hide Action Buttons](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/show-hide-action-buttons.gif)

<br>

### ⚡ Run, Use, or Copy

| Action   | What it does                                                                           |
| -------- | -------------------------------------------------------------------------------------- |
| **Run**  | Executes the command after a confirmation dialog where you can choose the shell to use |
| **Use**  | Pastes it into the terminal input so you can review or edit it before running          |
| **Copy** | Copies the resolved command to your clipboard                                          |

![Run, Use, and Copy](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/three-ways-to-run-a-command.gif)

<br>

### 🔤 Variables

Add `${variableName}` placeholders to any command template. When you run or use the command, a dialog prompts you to fill in the values.

#### Variable Types

Each variable in the **Add Command** and **Edit Command** forms has a **Type** dropdown next to it:

| Type       | What it holds                            | Best for                                 |
| ---------- | ---------------------------------------- | ---------------------------------------- |
| **Text**   | A value you type each time (the default) | Names, paths, numbers                    |
| **Toggle** | A fixed value you switch On or Off       | Optional flags such as `-y` or `--force` |
| **Enum**   | A value you pick from a list you define  | A few known options such as `dev`/`prod` |

#### Toggle Variables

A Toggle holds a fixed value that you switch On or Off before running a command. While it is **On**, the value takes the place of the variable. While it is **Off**, the variable is left out as if it were not in the command, for example `${force}` with the value `--force` in `git push ${force} origin main`.

![Variables Toggle Switch](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/toggle-switch.gif)

1. In the command form, set the variable's **Type** to **Toggle** and enter its value. The value is required and is saved with the command.
2. Use the switch that appears next to the Type to set its On/Off state. A Toggle starts **Off**.
3. In the **Enter Variable Values** dialog a Toggle shows a switch next to its value. You can change the switch but not the value. A Toggle alone never opens the dialog: click **Edit Variables** in the run confirmation, or hold **Ctrl** (⌘ on macOS) while clicking **Insert**.

The On/Off state is kept in the scope chosen under **Variables store location**, so it follows the same rules as any other value.

#### Three Independent Scopes

Each variable value can be saved in one of three independent scopes:

| Scope      | Saved to                                                                           | Best for                               |
| ---------- | ---------------------------------------------------------------------------------- | -------------------------------------- |
| **Local**  | `.vscode/runbox.data.json` (or the folder set by `runBox.localWorkspaceFilesPath`) | Values that differ per project         |
| **Global** | `~/.runbox/data.json`                                                              | Values shared across all projects      |
| **Off**    | Session memory only, never written to disk                                         | One-time values you don't need to keep |

Switching the scope never deletes the value stored in the other scopes.

![Variables Scopes And Types](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/variable-scopes-and-types.gif)

#### Auto Variables

`${@date}`, `${@time}`, `${@username}`, `${@workspaceFolder}`, and `${@workspaceName}` are resolved automatically, with no input required. The `@` marker keeps them separate from your own variables, so a plain `${date}` stays a regular variable you fill in. Use the **Insert variable** link above the command template to add one at the cursor instead of typing it.

![Auto Variables](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/auto-variables.gif)

#### Enum Variables

Predefine a fixed list of options for a variable and pick one from a dropdown when you run the command, for example `${env}` with `dev`, `staging`, and `production`. To define the options, set the variable's **Type** to **Enum** and click **Set Enum** next to it.

![Enum Variables](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/enum-variables.gif)

#### Keyboard Shortcuts for Variable Fields

While a variable field is focused in the variables dialog, press **Ctrl+Shift+E** (⌘⇧E on macOS) to set it to an empty value, or **Ctrl+Shift+O** (⌘⇧O) to pick a file path with the native file dialog. These shortcuts only take over from VS Code's own shortcuts while a variable field has focus.

<br>

### ✨ Generate Commands with AI

Describe what you need in plain language (for example, "commands to manage a MySQL database"). Use **Create with AI** to generate a complete category with groups and commands, or **Add with AI** to generate a single command for the selected group. Review the results, select the ones you want, and insert them.

![Generate Commands with AI](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/generate-commands-with-ia.gif)

**8 AI providers supported:** Google Gemini · OpenAI · Anthropic Claude · DeepSeek · Groq · Mistral AI · Cohere · StepFun

<p align="center"><img src="docs/images/faqs/ai-settings.png" alt="AI Settings walkthrough" /></p>

Open **AI Settings** to pick a provider and model, save your API key (stored encrypted in your operating system's credential manager), refresh the model list, check the connection, and view the provider's rate limits.  
See the [AI Settings walkthrough](docs/faqs.md#ai-settings-walkthrough) for screenshots of each step.

> [!NOTE]
> AI features are optional and use your own API key. Open the panel, click **AI Settings**, choose a provider, and paste your key. Several providers offer **free tiers**: Gemini, DeepSeek, and Groq are good starting points. See the [FAQ](docs/faqs.md#-ai-assistant) for where to get a key.

<br>

### 📖 Explain Commands with AI

Click the **Explain** button on any command to get a structured breakdown: what it does, what each part means, practical examples, and warnings. The result is rendered directly inside the panel. Ctrl/Cmd+click the button to choose a different language for a single explanation.

![Explain Commands with AI](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/explain-command-with-ia.gif)

<br>

### ⭐ Favorites

Add any command to **Global** favorites (available in every project), **Local Workspace** favorites (this project only), or both. Click the favorite button to choose, or use the shortcuts: Ctrl/Cmd+click adds to Global, Shift+click adds to Local, and Ctrl/Cmd+Shift+click adds to both. From the Favorites tab, you can jump back to the original command at any time.

<br>

### 🕘 Recent Commands

Every command you run or use is tracked with its last run time and run count. Revisit or re-run recent commands from the Recent tab without searching the full list, and clear the history whenever you like.

<br>

### 🔍 Search

Find any command across all categories. Click the magnifier button next to the gear, or press **Ctrl+F** (**Cmd+F** on macOS) anywhere in the panel, and a Search tab opens with the cursor ready in its box. Every word you type must appear in the command's Title, Description, Template, or Category / Group, and the matching words are highlighted in the results. Narrow the search to one category with the dropdown, step through the results with the arrow keys or Enter, and use the same Run, Copy, Favorite, Edit, and Delete buttons as in the Commands tab. In a narrow panel, each result stacks into rows so the table never needs a horizontal scrollbar.

<br>

### 🖥️ Target Shell

Assign a target shell (Windows PowerShell, PowerShell 7+, Command Prompt, Bash / Git Bash, WSL, Zsh, or Sh) to any command from the Add/Edit form. When you click **Run**, RunBox pre-selects a terminal profile on your machine that matches it, and you can still pick any other profile before confirming. A small indicator below the field shows whether your selection matches a configured profile. Commands generated by AI are tagged with the shell you generate them for, so their syntax matches it.

![Target Shell Selection](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/target-shell-selection.gif)

> [!TIP]
> The target shell is a suggestion, never a restriction. If no profile matches, or the command is set to **Any Shell**, VS Code's default terminal profile is used. See the [FAQ](docs/faqs.md) for how profiles are matched.

<br>

### 🗂️ Current Workspace

A special category that always appears first whenever a workspace folder is open. Commands and groups added under **Current Workspace** are stored privately in `.vscode/runbox.data.json` (or in the folder set by `runBox.localWorkspaceFilesPath`) instead of the shared global file, so they appear only in this exact workspace folder and never in any other project.

![Current Workspace](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/current-workspace.gif)

This is useful for commands that only make sense for one specific project, such as a project-specific build script, that you never want showing up when you open a different project.

> [!NOTE]
> Commands under **Current Workspace** can only be added to **Local Workspace** favorites (never Global), and their variables can only use the **Local** or **Off** scope (never Global).

<br>

### 🗃️ Multi-Root Workspace Support

A workspace folder selector appears in the panel when you work in a multi-root workspace. Local variables, local favorites, and auto variables such as `${@workspaceFolder}` and `${@workspaceName}` automatically reflect the selected folder, and **Run** opens the terminal in that folder.

![Multi-Root Workspace](https://raw.githubusercontent.com/Abdulla-Aldosari/repo-assets/refs/heads/main/RunBox/multi-root-workspace.gif)

How the folder is chosen when the panel opens is controlled by the `runBox.multiRootFolderResolution` setting. See the [Settings Reference](docs/settings.md) for the available modes.

<br>

### 🛡️ Safe Across Multiple Windows

Open RunBox in as many VS Code windows as you like, whether they show different projects or the same project (opened again with **File > Duplicate Workspace**). Every save is written atomically, and saving a command, a favorite, or a variable value in one window never erases what another window just saved. Every open window also updates live to reflect changes made elsewhere. If two windows edit the exact same command at the same time, a dialog lets you choose which version to keep.

<br>

## Data Storage, Backup & Sharing

RunBox stores everything in plain JSON files that you can open, back up, or share:

| File                                             | Contents                                                                                         | Open from the panel with  |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------- |
| `~/.runbox/commands.json`                        | All global categories, groups, and commands                                                      | **Open Global JSON**      |
| `~/.runbox/data.json`                            | Global variable values and Global favorites                                                      | **Open Global Data JSON** |
| `.vscode/runbox.data.json` (inside each project) | Current Workspace category (its groups and commands), Local variable values, and Local favorites | **Open Local Data JSON**  |

To back up your command library or share it with your team, copy `~/.runbox/commands.json`, plus `~/.runbox/data.json` if you also want your global variable values and favorites. Anyone can restore them by placing the files at the same paths on their machine.

## Privacy & Security

- **API keys** are stored in VS Code's `SecretStorage`, which uses your operating system's credential manager. They are never written to settings or workspace files.
- **Variable values are stored in plaintext.** Values you save for command variables are written as-is to plain JSON files — `~/.runbox/data.json` (Global scope) and `.vscode/runbox.data.json` (Local scope). Never store passwords, API keys, tokens, or other secrets as variable values.
- **Keep credentials out of your commands.** Reference a secret from your shell's environment (a variable exported in your shell profile, or a password-manager/secret CLI) instead of writing the secret itself into a command or a variable, so it never gets saved to a RunBox JSON file.
- **Use the Off scope for one-time secrets.** A variable value saved with the Off scope stays in memory for the current session only and is never written to disk — the safest choice for a password you only need once.
- **No telemetry.** RunBox does not collect or send usage data.
- **AI requests** are sent only when you use an AI feature, and only to the provider you selected. They contain your prompt (and the name of the selected terminal profile) when generating, or the command template when explaining.
- **Local data files** (`.vscode/runbox.data.json`) can contain variable values such as hostnames or tokens. Add the file to `.gitignore` if your project is shared.

## Requirements

- VS Code 1.90.0 or later.
- An API key from a supported provider, only if you want to use the AI features.

## Getting Started

1. Install RunBox from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Abdulla-Aldosari.runbox) or [Open VSX](https://open-vsx.org/extension/Abdulla-Aldosari/runbox), or search for **RunBox** in the Extensions view.
2. Open the panel with `F4 F4` (press F4 twice), or run **RunBox: Open Panel** from the Command Palette.
3. Create a category and, optionally, add groups to it.
4. Add your first command. Use `${variableName}` placeholders for any values that change between runs.
5. Click **Run**, **Use**, or **Copy** to execute it.

## Documentation

- [Settings Reference](docs/settings.md): all configuration options explained
- [Frequently Asked Questions](docs/faqs.md): common questions and troubleshooting
- [Changelog](CHANGELOG.md): release history

## License

[MIT](LICENSE)
