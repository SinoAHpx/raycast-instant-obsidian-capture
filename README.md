# Instant Obsidian Capture

Capture a thought into Obsidian without leaving Raycast. The command lets you:

- Pick any Obsidian vault detected from `obsidian.json` (the last chosen vault is remembered).
- Optionally target a sub-folder inside the vault.
- Provide a note title, body content, and optional summary field.
- Auto-complete existing vault tags (with search) and create new tags on the fly.
- Automatically create the Markdown file with YAML frontmatter (`summary`, `tags`, `created`).
- Jump straight to the captured note inside Obsidian when the file is written.

> **Heads up:** Opening the note after capture uses the [Obsidian Advanced URI](https://github.com/Vinzent03/obsidian-advanced-uri) community plugin. Make sure it is installed and enabled in Obsidian. If the plugin is unavailable, the command falls back to the standard `obsidian://open` URL scheme.

## Usage

1. Launch the `Capture` command from Raycast.
2. Choose the vault, set an optional note path, and fill in the title, summary (optional), content, and tags.
3. Submit to create the Markdown note inside the vault. Existing files are not overwritten.

If no vaults are listed, open Obsidian once so it writes `obsidian.json`, or reveal the config folder directly from the command to inspect the file.

> ℹ️ The extension scans Markdown files in the selected vault to offer tag suggestions. Large vaults may take a few seconds the first time they are loaded.

## Generate Test Notes

To stress-test the extension against a large vault, use the helper script in the project root:

```bash
node generate-test-notes.js --vault ~/Documents/Obsidian/Vault --count 5000 --max-tags 8
```

The script creates randomly tagged Markdown notes (with nested folders) and can be customised via `--count`, `--max-tags`, and `--folders`.
