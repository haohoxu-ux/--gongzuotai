import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { targetAccount, verifySnapshot } from "./douyin-snapshot.ts";

const base = (process.env.WORKBENCH_STORE || ".local/workbench.json") + ".sun-douyin";
const read = async (name: string) => JSON.parse((await readFile(name,"utf8")).replace(/^\uFEFF/,""));
const { douyinId } = targetAccount.parse(await read(base + ".target.json"));
if (!process.argv[2]) throw new Error("请指定已经核对的导入文件路径");
const snapshot = verifySnapshot(douyinId, await read(process.argv[2]));
const file = base + ".snapshot.json";
const temp = file + "." + randomUUID() + ".tmp";
try {
  await writeFile(temp, JSON.stringify(snapshot, null, 2), {flag:"wx"});
  await rename(temp, file);
} finally {
  await rm(temp, { force:true });
}
console.log("已核对抖音号并导入", snapshot.profile.nickname, snapshot.report.works.length, "条已发布作品，", snapshot.report.scheduled?.length ?? 0, "条定时记录，", snapshot.report.restricted?.length ?? 0, "条不适宜公开记录");
