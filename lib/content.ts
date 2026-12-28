import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accounts, demoDate } from "./accounts.ts";
import { projects, demoTeachers } from "./mock-feishu.ts";
import { contentTypes, demoIdentities, intakeYears, type DemoActor, type DraftType } from "./content-options.ts";

export const demoActorSchema = z.enum(demoIdentities.map(({ id }) => id));

export const inputSchema = z.object({
  teacherId: demoActorSchema,
  accountId: z.string().min(1),
  projectId: z.string().min(1),
  intakeYear: z.number().int().refine((year) => intakeYears.includes(year), "招生年份超出演示范围"),
  type: z.enum(["idea", "script", "note", "moment"]),
  brief: z.string().trim().max(160),
});
export const revisionSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(5000),
});

export type DraftInput = z.infer<typeof inputSchema>;
type Claim = { factId: string; version: string; label: string; text: string; source: string; expires: string; year: number };
export type Revision = {
  id: string; title: string; hook: string; body: string; action: string; styleSource: string;
  claims: Claim[]; warnings: string[]; createdAt: string; approvedAt?: string;
};
export type Receipt = { id: string; draftId: string; revisionId: string; recipient: string; sentAt: string; mode: "mock" };
export type Draft = { id: string; input: DraftInput; project: string; revisions: Revision[] };
export type Job = { id: string; draftId: string; status: "completed"; createdAt: string; provider: "mock"; };
export type Store = { drafts: Record<string, Draft>; jobs: Record<string, Job>; receipts: Record<string, Receipt> };

export class DomainError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createStore(): Store {
  return { drafts: {}, jobs: {}, receipts: {} };
}

function requireAccount(actor: DemoActor, teacherId: DemoActor, accountId: string) {
  if (teacherId !== actor || !accounts.some((account) => account.id === accountId && account.teacherId === actor)) {
    throw new DomainError(403, "当前演示身份没有该账号权限。");
  }
}

export function getDraft(store: Store, actor: DemoActor, id: string) {
  const draft = store.drafts[id];
  if (!draft) throw new DomainError(404, "找不到这份稿件。");
  requireAccount(actor, draft.input.teacherId, draft.input.accountId);
  return draft;
}

export function draftsFor(store: Store, actor: DemoActor) {
  return Object.values(store.drafts).filter((draft) => draft.input.teacherId === actor &&
    accounts.some((account) => account.id === draft.input.accountId && account.teacherId === actor)).reverse();
}

function getCurrentRevision(draft: Draft, id: string) {
  const revision = draft.revisions.at(-1)!;
  if (revision.id !== id) throw new DomainError(409, "稿件已经更新，请打开最新版本。");
  return revision;
}

function formatBody(type: DraftType, actor: DemoActor, facts: Claim[]) {
  if (!facts.length) return "先说清楚家长最想了解的问题。具体项目要求、费用和时间等待补充已审资料后再写入。";
  const [first, ...rest] = facts;
  const next = rest.map((fact) => fact.text + "。").join("\n");
  const step = actor === "sun" ? "第一步，" : "我们可以先一起确认：";
  if (type === "idea") return "家长问题：我应该从哪里开始准备？\n切入点：" + first.text + "。\n后续可讲：" + next;
  if (type === "moment") return "最近常有家长问我，怎么开始做升学准备？\n" + step + first.text + "。\n" + next;
  if (type === "note") return "可收藏的准备清单\n• " + [first, ...rest].map((fact) => fact.text).join("\n• ");
  return step + first.text + "。\n" + next;
}

export function generate(store: Store, actor: DemoActor, input: DraftInput) {
  requireAccount(actor, input.teacherId, input.accountId);
  const project = projects.find((item) => item.id === input.projectId);
  if (!project) throw new DomainError(400, "请选择可用的项目。");
  const teacher = demoTeachers.find((item) => item.id === actor)!;
  const available = project.facts.filter((fact) => fact.year === input.intakeYear);
  const claims = available.filter((fact) => fact.expires >= demoDate).map((fact) => ({
    factId: fact.id, version: fact.version, label: fact.label, text: fact.text, source: fact.source, expires: fact.expires, year: fact.year,
  }));
  const briefWords = input.brief.split(/[，、。；,\s]+/u).filter((word) => word.length >= 2);
  const relevance = (claim: Claim) => briefWords.filter((word) => (claim.label + claim.text).includes(word)).length;
  claims.sort((left, right) => relevance(right) - relevance(left));
  const warnings = claims.length ? [] : ["缺少该项目和年份的有效已审事实，请补充资料后重新生成。"];
  if (available.some((fact) => fact.expires < demoDate)) warnings.push("该年份包含过期资料，已排除。");
  const createdAt = new Date().toISOString();
  const revision: Revision = {
    id: randomUUID(), title: project.name + (input.type === "script" ? "，从哪里开始？" : "｜" + contentTypes[input.type]),
    hook: teacher.topicLead + "。", body: formatBody(input.type, actor, claims),
    action: teacher.action, styleSource: teacher.source, warnings, claims, createdAt,
  };
  const draft: Draft = { id: randomUUID(), input, project: project.name, revisions: [revision] };
  const job: Job = { id: randomUUID(), draftId: draft.id, status: "completed", createdAt, provider: "mock" };
  store.drafts[draft.id] = draft;
  store.jobs[job.id] = job;
  return { job, draft };
}

export function revise(store: Store, actor: DemoActor, id: string, revisionId: string, changes: z.infer<typeof revisionSchema>) {
  const draft = getDraft(store, actor, id);
  const previous = getCurrentRevision(draft, revisionId);
  const base = draft.revisions[0];
  const revised = { ...previous, ...changes };
  if (previous.body === revised.body && previous.title === revised.title) return previous;
  const knownText = [base.title, base.body, ...previous.claims.map((claim) => claim.text)].join(" ");
  const numericClaims = /[0-9０-９]+(?:[.,，．][0-9０-９]+)*(?:\s*(?:年|月|日|万|千|元|美元|令吉|分|%|％))?|[一二三四五六七八九十百]+\s*(?:万元|千元|百元|元|分|月|日)|保录取|保证录取|百分百录取/gu;
  const supportedNumbers = new Set(knownText.match(numericClaims) ?? []);
  const unsupported = (revised.title + " " + revised.body).match(numericClaims)?.some((match) => !supportedNumbers.has(match));
  const revision: Revision = {
    ...revised, id: randomUUID(), createdAt: new Date().toISOString(), approvedAt: undefined,
    warnings: [...base.warnings, ...(unsupported ? ["新增数字、日期或录取承诺缺少有效出处，请核验后修改。"] : [])],
  };
  draft.revisions.push(revision);
  return revision;
}

export function approve(store: Store, actor: DemoActor, id: string, revisionId: string) {
  const draft = getDraft(store, actor, id);
  const revision = getCurrentRevision(draft, revisionId);
  if (!revision.claims.length || revision.claims.some((claim) => claim.expires < demoDate) ||
      revision.warnings.some((warning) => warning.includes("缺少"))) {
    throw new DomainError(409, "当前稿件仍有待核验事实，请补充有效依据。");
  }
  revision.approvedAt ??= new Date().toISOString();
  return revision;
}

export function deliver(store: Store, actor: DemoActor, id: string, revisionId: string) {
  const draft = getDraft(store, actor, id);
  const revision = getCurrentRevision(draft, revisionId);
  if (!revision.approvedAt) throw new DomainError(409, "请先审核当前稿件版本。");
  if (revision.claims.some((claim) => claim.expires < demoDate)) throw new DomainError(409, "稿件引用已过期，请重新生成。");
  return store.receipts[revision.id] ??= {
    id: "mock-" + randomUUID(), draftId: id, revisionId, mode: "mock", sentAt: new Date().toISOString(),
    recipient: demoTeachers.find((teacher) => teacher.id === actor)!.label,
  };
}

