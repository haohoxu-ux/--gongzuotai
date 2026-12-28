import "server-only";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { createStore, type Store } from "./content.ts";

const filename = process.env.WORKBENCH_STORE || join(process.cwd(), ".local", "workbench.json");
const runtime = globalThis as typeof globalThis & { workbenchWrites?: Promise<unknown> };

export async function readStore(): Promise<Store> {
  try {
    return JSON.parse(await readFile(/* turbopackIgnore: true */ filename, "utf8")) as Store;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createStore();
    throw error;
  }
}

export function updateStore<T>(operation: (store: Store) => T): Promise<T> {
  const next = (runtime.workbenchWrites ?? Promise.resolve()).then(async () => {
    const store = await readStore();
    const value = operation(store);
    await mkdir(dirname(filename), { recursive: true });
    const temp = filename + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temp, JSON.stringify(store, null, 2), "utf8");
      await rename(temp, filename);
    } finally {
      await rm(temp, { force: true });
    }
    return value;
  });
  runtime.workbenchWrites = next.catch(() => {});
  return next;
}

