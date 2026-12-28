import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connection } from "next/server";
import { savedOwner } from "./desktop-store";
import { targetAccount, verifySnapshot, verifyProfile, verifyReport, type DouyinData } from "./douyin-snapshot";

async function readJson(path: string) {
  try {
    return JSON.parse(await readFile(/* turbopackIgnore: true */ path, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function loadDouyin(): Promise<{targetId: string; douyin: DouyinData | null}> {
  await connection();
  // Keep isolated workbench stores (including browser tests) separate from the real account.
  const base = process.env.WORKBENCH_STORE || join(process.cwd(), ".local", "workbench.json");
  const target = await readJson(base + ".sun-douyin.target.json");
  const targetId = target === undefined ? "" : targetAccount.parse(target).douyinId;
  const owner = savedOwner("sun-douyin");
  if(owner && owner !== targetId) return {targetId: owner, douyin: null};
  const bundle = await readJson(base + ".sun-douyin.snapshot.json");
  if (targetId && bundle !== undefined) return { targetId, douyin: verifySnapshot(targetId, bundle) };
  const raw = await readJson(base + ".sun-douyin.profile.json");
  if (!targetId || raw === undefined) return {targetId, douyin: null};
  const profile = verifyProfile(targetId, raw);
  const report = await readJson(base + ".sun-douyin.creator.json");
  return { targetId, douyin: { profile, report: report === undefined ? null : verifyReport(profile, report) } };
}
