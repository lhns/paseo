import { promises as fs } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../../test-utils/temp-dir.js";
import {
  codexChatsHome,
  createCodexAccountHome,
  refreshCodexAccountHome,
  removeAccountDirectory,
} from "./codex-home.js";

let root: string;
let own: string;
let account: string;

const read = (...parts: string[]) => fs.readFile(path.join(...parts), "utf8");
const refuseLinks = async () => {
  throw Object.assign(new Error("no privilege"), { code: "EPERM" });
};

beforeEach(async () => {
  root = await createTempDir("codex-home-");
  own = path.join(root, "own");
  account = path.join(root, "account");
  await fs.mkdir(path.join(own, "skills", "mine"), { recursive: true });
  await fs.writeFile(path.join(own, "skills", "mine", "SKILL.md"), "skill");
  await fs.writeFile(path.join(own, "config.toml"), "a = 1\n");
  await fs.writeFile(path.join(own, "AGENTS.md"), "notes");
  await fs.writeFile(path.join(own, "auth.json"), "own login");
});

afterEach(() => removeTempDir(root));

test("shares settings, instructions, skills and chats, but not the login", async () => {
  await createCodexAccountHome(account, own);
  expect(await read(account, "config.toml")).toBe("a = 1\n");
  expect(await read(account, "AGENTS.md")).toBe("notes");
  expect(await read(account, "skills", "mine", "SKILL.md")).toBe("skill");
  await expect(fs.stat(path.join(account, "auth.json"))).rejects.toThrow();

  await fs.writeFile(path.join(account, "sessions", "chat.jsonl"), "chat");
  expect(await read(own, "sessions", "chat.jsonl")).toBe("chat");
  expect(codexChatsHome(account)).toBe(codexChatsHome(own));
});

test("copies files where links to them aren't allowed, and renews the copies", async () => {
  await createCodexAccountHome(account, own, refuseLinks);
  expect((await fs.lstat(path.join(account, "config.toml"))).isSymbolicLink()).toBe(false);
  await fs.writeFile(path.join(own, "config.toml"), "a = 2\n");
  await refreshCodexAccountHome(account, refuseLinks);
  expect(await read(account, "config.toml")).toBe("a = 2\n");
  expect(await read(account, "skills", "mine", "SKILL.md")).toBe("skill");
});

test("leaves a folder that isn't an account's alone", async () => {
  const before = await fs.readdir(own);
  await refreshCodexAccountHome(own);
  await refreshCodexAccountHome(undefined);
  await refreshCodexAccountHome(path.join(root, "missing"));
  expect(await fs.readdir(own)).toEqual(before);
});

test("deleting an account's folder deletes nothing it shares", async () => {
  await createCodexAccountHome(account, own);
  await fs.writeFile(path.join(own, "sessions", "chat.jsonl"), "chat");
  await removeAccountDirectory(account);
  await expect(fs.stat(account)).rejects.toThrow();
  expect(await read(own, "sessions", "chat.jsonl")).toBe("chat");
  expect(await read(own, "skills", "mine", "SKILL.md")).toBe("skill");
  expect(await read(own, "config.toml")).toBe("a = 1\n");
  await removeAccountDirectory(account);
});
