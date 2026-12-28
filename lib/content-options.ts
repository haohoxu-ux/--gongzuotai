import { teachers } from "./accounts.ts";

export const demoIdentities = teachers.map(({ id, name }) => ({ id, label: name }));
export type DemoActor = (typeof demoIdentities)[number]["id"];

export const projectOptions = [
  { id: "malaysia", name: "马来西亚本科申请" },
  { id: "pathway", name: "国际本科项目规划" },
] as const;

export type DraftType = "idea" | "script" | "note" | "moment";
export const contentTypes: Record<DraftType, string> = { idea: "选题", script: "口播文字稿", note: "图文笔记", moment: "朋友圈文案" };
export const intakeYears = [2026, 2027, 2028];

