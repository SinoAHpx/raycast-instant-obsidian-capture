# Instant Obsidian Capture

Capture a thought into Obsidian without leaving Raycast. The command lets you:

- Pick any Obsidian vault detected from `obsidian.json` (the last chosen vault is remembered).
- Optionally target a sub-folder inside the vault.
- Provide a note title, body content, and comma-separated tags.
- Automatically create the Markdown file with YAML frontmatter (`title`, `tags`, `created`).

## Usage

1. Launch the `Capture` command from Raycast.
2. Choose the vault, set an optional note path, and fill in the title/content/tags.
3. Submit to create the Markdown note inside the vault. Existing files are not overwritten.

If no vaults are listed, open Obsidian once so it writes `obsidian.json`, or reveal the config folder directly from the command to inspect the file.
