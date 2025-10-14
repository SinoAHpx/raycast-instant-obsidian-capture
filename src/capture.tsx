import { Action, ActionPanel, Form, LocalStorage, Toast, open, popToRoot, showToast } from "@raycast/api";
import fs from "fs/promises";
import type { Dirent } from "fs";
import os from "os";
import path from "path";
import { useCallback, useEffect, useState } from "react";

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
  summary?: string;
  tags?: string[];
};

export default function Command() {
  const [vaults, setVaults] = useState<Vault[]>([]);
  const [selectedVault, setSelectedVault] = useState<string>();
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [tagSuggestions, setTagSuggestions] = useState<string[]>([]);
  const [isLoadingTags, setIsLoadingTags] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const refreshVaultTags = useCallback(async (vaultId: string) => {
    setIsLoadingTags(true);
    try {
      const tags = await collectVaultTags(vaultId);
      setTagSuggestions(deduplicateTags(tags));
      setSelectedTags([]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load tags";
      await showToast({
        style: Toast.Style.Failure,
        title: "Failed to load tags",
        message,
      });
    } finally {
      setIsLoadingTags(false);
    }
  }, []);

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

        if (initialVaultId) {
          await refreshVaultTags(initialVaultId);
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
  }, [refreshVaultTags]);

  useEffect(() => {
    async function hydrateTags() {
      if (!selectedVault) {
        setTagSuggestions([]);
        setSelectedTags([]);
        setIsLoadingTags(false);
        return;
      }

      setSelectedTags([]);
      setTagSuggestions([]);
      await refreshVaultTags(selectedVault);
    }

    void hydrateTags();
  }, [refreshVaultTags, selectedVault]);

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

    const uniqueTags = deduplicateTags(values.tags ?? selectedTags);

    const relativePath = sanitizeRelativePath(values.notePath);
    const targetDirectory = relativePath ? path.join(vault.path, relativePath) : vault.path;
    const noteFilePath = path.join(targetDirectory, `${sanitizedTitle}.md`);

    const frontmatterLines = ["---"];
    if (values.summary?.trim()) {
      frontmatterLines.push(`summary: ${values.summary.trim()}`);
    }
    if (uniqueTags.length > 0) {
      frontmatterLines.push("tags:");
      uniqueTags.forEach((tag) => frontmatterLines.push(`  - ${tag}`));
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

      const relativeNotePath = path.relative(vault.path, noteFilePath).replace(/\\/g, "/");
      const relativeWithoutExtension = relativeNotePath.replace(/\.md$/i, "");

      try {
        await open(buildAdvancedObsidianUri(vault.name, relativeWithoutExtension));
      } catch {
        try {
          await open(buildObsidianUri(noteFilePath));
        } catch {
          // Ignore failures opening Obsidian, the note is already written.
        }
      }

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
      <Form.TextField id="summary" title="Summary" placeholder="Optional frontmatter summary" />
      <Form.TagPicker
        id="tags"
        title="Tags"
        placeholder="Search existing or enter new tags"
        value={selectedTags}
        info={
          isLoadingTags
            ? "Scanning vault for tags..."
            : tagSuggestions.length === 0
              ? "No tags detected yet; new tags will be created automatically."
              : undefined
        }
        onChange={(updated) => {
          setSelectedTags(updated);
          setTagSuggestions((prev) => deduplicateTags([...prev, ...updated]));
        }}
      >
        {tagSuggestions.map((tag) => (
          <Form.TagPicker.Item key={tag} value={tag} title={tag} />
        ))}
      </Form.TagPicker>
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

function buildAdvancedObsidianUri(vaultName: string | undefined, relativeNotePath: string): string {
  const params = new URLSearchParams();
  if (vaultName?.trim()) {
    params.set("vault", vaultName.trim());
  }
  params.set("filepath", relativeNotePath);
  params.set("openmode", "new");
  return `obsidian://adv-uri?${params.toString()}`;
}

function buildObsidianUri(notePath: string): string {
  return `obsidian://open?path=${encodeURIComponent(notePath)}`;
}

function deduplicateTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  tags.forEach((tag) => {
    const normalized = tag.trim();
    if (!normalized) {
      return;
    }
    const key = normalized.toLocaleLowerCase();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    result.push(normalized);
  });

  return result;
}

async function collectVaultTags(vaultPath: string): Promise<string[]> {
  const tags = new Set<string>();
  const pendingDirectories: string[] = [vaultPath];
  const visitedDirectories = new Set<string>();

  while (pendingDirectories.length > 0) {
    const currentDir = pendingDirectories.pop();
    if (!currentDir) {
      continue;
    }

    if (visitedDirectories.has(currentDir)) {
      continue;
    }
    visitedDirectories.add(currentDir);

    let entries: Dirent[];
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        continue;
      }

      const entryPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        pendingDirectories.push(entryPath);
        continue;
      }

      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) {
        continue;
      }

      let content: string;
      try {
        content = await fs.readFile(entryPath, "utf8");
      } catch {
        continue;
      }

      extractTagsFromContent(content).forEach((tag) => tags.add(tag));
    }
  }

  return Array.from(tags).sort((a, b) => a.localeCompare(b));
}

function extractTagsFromContent(content: string): string[] {
  const output = new Set<string>();

  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    extractTagsFromFrontmatter(frontmatterMatch[1]).forEach((tag) => output.add(tag));
  }

  const inlineRegex = /(^|\s)#([^\s#/][^\s#]*)/g;
  let inlineMatch: RegExpExecArray | null;
  while ((inlineMatch = inlineRegex.exec(content)) !== null) {
    const rawTag = inlineMatch[2];
    const normalized = normalizeTag(rawTag);
    if (normalized) {
      output.add(normalized);
    }
  }

  return Array.from(output);
}

function extractTagsFromFrontmatter(frontmatter: string): string[] {
  const results: string[] = [];
  const lines = frontmatter.split(/\r?\n/);
  let collectingList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const lowerTrimmed = trimmed.toLowerCase();

    if (!collectingList) {
      if (!lowerTrimmed.startsWith("tags:")) {
        continue;
      }

      const value = trimmed.slice(trimmed.indexOf(":") + 1).trim();
      if (!value) {
        collectingList = true;
        continue;
      }

      parseInlineTagValue(value).forEach((tag) => results.push(tag));
      collectingList = false;
    } else {
      if (!trimmed.startsWith("-")) {
        collectingList = false;
        continue;
      }

      const listValue = trimmed.slice(1).trim();
      if (listValue.length === 0) {
        continue;
      }
      const normalized = normalizeTag(listValue.replace(/^["']|["']$/g, ""));
      if (normalized) {
        results.push(normalized);
      }
    }
  }

  return results;
}

function parseInlineTagValue(value: string): string[] {
  const trimmed = value.replace(/^["']|["']$/g, "");

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const inner = trimmed.slice(1, -1);
    return inner
      .split(",")
      .map((part) => normalizeTag(part.replace(/^["']|["']$/g, "")))
      .filter((tag): tag is string => Boolean(tag));
  }

  const normalized = normalizeTag(trimmed);
  return normalized ? [normalized] : [];
}

function normalizeTag(raw: string): string {
  const unquoted = raw.replace(/^["']|["']$/g, "");
  const cleaned = unquoted
    .replace(/^#+/, "")
    .trim()
    .replace(/[.,;:!?]+$/g, "");
  return cleaned;
}
