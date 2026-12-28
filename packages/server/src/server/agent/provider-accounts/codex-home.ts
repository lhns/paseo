import { promises as fs, realpathSync } from "node:fs";
import path from "node:path";
import { ensurePrivateDirectory, writePrivateFileAtomic } from "../../private-files.js";

/**
 * Codex keeps its login in the same folder as everything else, and has no setting that moves only
 * the login. So a second account gets a folder of its own that holds the login, and whose other
 * parts are links into the folder of the agent's own sign-in.
 */

const SHARED_DIRECTORIES = [
  "sessions",
  "archived_sessions",
  // Two accounts must not write to one chat at a time.
  "thread-writer-locks",
  "skills",
  "prompts",
  "rules",
  "memories",
  "plugins",
  "agents",
];
const SHARED_FILES = ["config.toml", "AGENTS.md", "AGENTS.override.md", "hooks.json"];
const MARKER = ".paseo-shared-home.json";

type Symlink = (target: string, link: string, type: "file") => Promise<void>;

function hasCode(error: unknown, ...codes: string[]): boolean {
  return codes.includes(String((error as NodeJS.ErrnoException | null)?.code));
}

async function readLink(file: string): Promise<string | null> {
  try {
    return path.resolve(path.dirname(file), await fs.readlink(file));
  } catch (error) {
    if (hasCode(error, "ENOENT", "EINVAL", "UNKNOWN")) return null;
    throw error;
  }
}

async function shareDirectory(target: string, link: string): Promise<void> {
  await fs.mkdir(target, { recursive: true, mode: 0o700 });
  if (await fs.lstat(link).catch(() => null)) return;
  // A junction needs no privilege on Windows. Elsewhere the type is ignored.
  await fs.symlink(target, link, "junction");
}

async function shareFile(target: string, link: string, symlink: Symlink): Promise<void> {
  if ((await readLink(link)) === path.resolve(target)) return;
  const source = await fs.readFile(target).catch((error: unknown) => {
    if (hasCode(error, "ENOENT")) return null;
    throw error;
  });
  const own = await fs.readFile(link).catch(() => null);
  try {
    // Beside the old one first, so that it is only gone once there is a link.
    const next = `${link}.${process.pid}.link`;
    await fs.rm(next, { force: true });
    await symlink(target, next, "file");
    await fs.rename(next, link);
  } catch (error) {
    // Windows without developer mode has no links to files: there it is a copy, renewed whenever
    // the account's Codex starts.
    if (!hasCode(error, "EPERM", "EACCES", "ENOTSUP", "UNKNOWN")) throw error;
    if (source && !own?.equals(source)) await fs.writeFile(link, source, { mode: 0o600 });
  }
}

async function shareHome(home: string, sharedWith: string, symlink: Symlink): Promise<void> {
  for (const name of SHARED_DIRECTORIES) {
    await shareDirectory(path.join(sharedWith, name), path.join(home, name));
  }
  for (const name of SHARED_FILES) {
    await shareFile(path.join(sharedWith, name), path.join(home, name), symlink);
  }
}

/** Makes `home` an account's folder that shares all but the login with `sharedWith`. */
export async function createCodexAccountHome(
  home: string,
  sharedWith: string,
  symlink: Symlink = fs.symlink,
): Promise<void> {
  ensurePrivateDirectory(home);
  await writePrivateFileAtomic(path.join(home, MARKER), JSON.stringify({ sharedWith }));
  await shareHome(home, sharedWith, symlink);
}

/** Before Codex starts in `home`: renews what an account's folder shares. Others are left alone. */
export async function refreshCodexAccountHome(
  home: string | undefined,
  symlink: Symlink = fs.symlink,
): Promise<void> {
  if (!home) return;
  const marker = await fs.readFile(path.join(home, MARKER), "utf8").catch((error: unknown) => {
    if (hasCode(error, "ENOENT", "ENOTDIR")) return null;
    throw error;
  });
  if (marker === null) return;
  const { sharedWith } = JSON.parse(marker) as { sharedWith?: unknown };
  if (typeof sharedWith === "string") await shareHome(home, sharedWith, symlink);
}

/** The folder whose chats `home` shows: accounts that share their chats have the same one. */
export function codexChatsHome(home: string): string {
  try {
    return path.dirname(realpathSync.native(path.join(home, "sessions")));
  } catch {
    return home;
  }
}

/** Deletes an account's folder but nothing its links lead to. */
export async function removeAccountDirectory(directory: string): Promise<void> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (hasCode(error, "ENOENT")) return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isSymbolicLink()) continue;
    const link = path.join(directory, entry.name);
    await fs.unlink(link).catch(async (error: unknown) => {
      // Windows removes a link to a directory as a directory.
      if (!hasCode(error, "EPERM", "EISDIR")) throw error;
      await fs.rmdir(link);
    });
  }
  await fs.rm(directory, { recursive: true, force: true, maxRetries: 3 });
}
