import { Action, ActionPanel, Form, LocalStorage, Toast, popToRoot, showToast } from "@raycast/api";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { useEffect, useState } from "react";

const OBSIDIAN_CONFIG_RELATIVE_PATH = path.join("Library", "Application Support", "obsidian", "obsidian.json");
const LAST_SELECTED_VAULT_KEY = "instant-obsidian-capture:last-selected-vault";

type Vault = {
  id: string;
  name: string;
  path: string;
};

type CaptureFormValues = {
  vault: string;
  notePath?: string;
  title: string;
  content?: string;
  tags?: string;
};

export default function Command() {
  const [vaults, setVaults] = useState<Vault[]>([]);
  const [selectedVault, setSelectedVault] = useState<string>();
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();

  useEffect(() => {
    let isMounted = true;
    async function bootstrap() {
      try {
        const [foundVaults, storedSelection] = await Promise.all([loadVaultsFromObsidian(), getStoredVaultSelection()]);

        if (!isMounted) {
          return;
        }

        setVaults(foundVaults);

        if (foundVaults.length === 0) {
          setLoadError("No Obsidian vaults found. Open Obsidian once or add a vault to obsidian.json.");
          setSelectedVault(undefined);
          await LocalStorage.removeItem(LAST_SELECTED_VAULT_KEY);
          return;
        }

        const validStoredSelection = storedSelection && foundVaults.some((vault) => vault.id === storedSelection);
        const initialVaultId = validStoredSelection ? storedSelection : foundVaults[0].id;

        setSelectedVault(initialVaultId);

        if (!validStoredSelection) {
          await LocalStorage.setItem(LAST_SELECTED_VAULT_KEY, initialVaultId);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to load Obsidian vaults.";
        if (!isMounted) {
          return;
        }
        setLoadError(message);
        setVaults([]);
        setSelectedVault(undefined);
        await showToast({
          style: Toast.Style.Failure,
          title: "Failed to load Obsidian vaults",
          message,
        });
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    bootstrap();

    return () => {
      isMounted = false;
    };
  }, []);

  async function handleSubmit(values: CaptureFormValues) {
    if (!values.title?.trim()) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Title is required",
      });
      return;
    }

    if (!values.vault) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Select an Obsidian vault",
      });
      return;
    }

    const vault = vaults.find((candidate) => candidate.id === values.vault);

    if (!vault) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Selected vault no longer available",
      });
      return;
    }

    await LocalStorage.setItem(LAST_SELECTED_VAULT_KEY, vault.id);

    const sanitizedTitle = sanitizeFileName(values.title);

    if (!sanitizedTitle) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Title has no valid characters",
      });
      return;
    }

    const relativePath = sanitizeRelativePath(values.notePath);
    const targetDirectory = relativePath ? path.join(vault.path, relativePath) : vault.path;
    const noteFilePath = path.join(targetDirectory, `${sanitizedTitle}.md`);

    const tags = parseTags(values.tags);

    const frontmatterLines = ["---", `title: ${values.title.trim()}`];
    if (tags.length > 0) {
      frontmatterLines.push("tags:");
      tags.forEach((tag) => frontmatterLines.push(`  - ${tag}`));
    }
    frontmatterLines.push(`created: ${new Date().toISOString()}`, "---");

    const sections = [frontmatterLines.join("\n")];
    const body = values.content?.trim();
    if (body) {
      sections.push(body);
    }

    try {
      await fs.mkdir(targetDirectory, { recursive: true });

      if (await fileExists(noteFilePath)) {
        await showToast({
          style: Toast.Style.Failure,
          title: "Note already exists",
          message: path.relative(vault.path, noteFilePath),
        });
        return;
      }

      await fs.writeFile(noteFilePath, `${sections.join("\n\n")}\n`, "utf8");

      await showToast({
        style: Toast.Style.Success,
        title: "Note captured",
        message: `${values.title.trim()} → ${vault.name}`,
      });

      popToRoot();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected error";
      await showToast({
        style: Toast.Style.Failure,
        title: "Failed to write note",
        message,
      });
    }
  }

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Obsidian Note" onSubmit={handleSubmit} />
          <Action.ShowInFinder title="Reveal Obsidian Config Folder" path={getObsidianConfigDirectory()} />
        </ActionPanel>
      }
    >
      {isLoading && <Form.Description text="Loading Obsidian vaults..." />}
      {loadError && <Form.Description text={loadError} />}
      <Form.Dropdown
        id="vault"
        title="Obsidian Vault"
        value={selectedVault}
        onChange={async (newValue) => {
          setSelectedVault(newValue);
          await LocalStorage.setItem(LAST_SELECTED_VAULT_KEY, newValue);
        }}
        storeValue
      >
        {vaults.length === 0 ? (
          <Form.Dropdown.Item value="" title="No vaults available" />
        ) : (
          vaults.map((vault) => <Form.Dropdown.Item key={vault.id} value={vault.id} title={vault.name} />)
        )}
      </Form.Dropdown>
      <Form.TextField id="notePath" title="Note Path" placeholder="Optional subfolders, e.g. journal/daily" />
      <Form.TextField id="title" title="Title" placeholder="Note title" autoFocus />
      <Form.TextArea id="content" title="Content" placeholder="Write your note content..." />
      <Form.TextField id="tags" title="Tags" placeholder="Comma-separated, e.g. work,idea" />
    </Form>
  );
}

async function loadVaultsFromObsidian(): Promise<Vault[]> {
  const configPath = path.join(os.homedir(), OBSIDIAN_CONFIG_RELATIVE_PATH);
  const vaults: Vault[] = [];

  try {
    const raw = await fs.readFile(configPath, "utf8");
    const parsed = JSON.parse(raw) as { vaults?: Record<string, { path: string; name?: string }> };
    const entries = parsed.vaults ? Object.values(parsed.vaults) : [];

    await Promise.all(
      entries.map(async (entry) => {
        const expandedPath = expandHome(entry.path);
        if (!expandedPath) {
          return;
        }

        try {
          const stats = await fs.stat(expandedPath);
          if (!stats.isDirectory()) {
            return;
          }
        } catch {
          return;
        }

        const normalizedPath = path.normalize(expandedPath);
        const name = entry.name?.trim() || path.basename(normalizedPath);
        vaults.push({
          id: normalizedPath,
          name,
          path: normalizedPath,
        });
      }),
    );
  } catch (error) {
    const message =
      error instanceof Error && "code" in error && (error as { code?: string }).code === "ENOENT"
        ? "Obsidian configuration not found."
        : error instanceof Error
          ? error.message
          : "Unknown error loading Obsidian config.";
    throw new Error(message);
  }

  vaults.sort((a, b) => a.name.localeCompare(b.name));
  return vaults;
}

async function getStoredVaultSelection(): Promise<string | null> {
  const stored = await LocalStorage.getItem<string>(LAST_SELECTED_VAULT_KEY);
  return stored ?? null;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function sanitizeFileName(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, " ");
}

function sanitizeRelativePath(rawPath: string | undefined): string {
  if (!rawPath) {
    return "";
  }

  const segments = rawPath
    .split(/[/\\]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..");

  return segments.join(path.sep);
}

function parseTags(rawTags: string | undefined): string[] {
  if (!rawTags) {
    return [];
  }

  return rawTags
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

function expandHome(inputPath: string): string {
  if (!inputPath) {
    return "";
  }

  if (inputPath.startsWith("~/")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }

  return inputPath;
}

function getObsidianConfigDirectory(): string {
  return path.dirname(path.join(os.homedir(), OBSIDIAN_CONFIG_RELATIVE_PATH));
}
