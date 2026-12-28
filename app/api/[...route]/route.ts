import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cookies } from "next/headers";
import { approve, deliver, demoActorSchema, DomainError, draftsFor, generate, getDraft, inputSchema, revise, revisionSchema } from "@/lib/content";
import { readStore, updateStore } from "@/lib/local-store";
import { demoTeachers } from "@/lib/mock-feishu";
import type { DemoActor } from "@/lib/content-options";

const versionBody = z.object({ revisionId: z.uuid() });
const cookieName = "workbench-demo-identity";
type Context = { params: Promise<{ route: string[] }> };

async function actor(): Promise<DemoActor> {
  const result = demoActorSchema.safeParse((await cookies()).get(cookieName)?.value);
  return result.success ? result.data : "sun";
}

function session(actor: DemoActor) {
  return { actor, style: demoTeachers.find((teacher) => teacher.id === actor)!.style };
}

function answer(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

function apiError(error: unknown) {
  if (error instanceof DomainError) return answer({ error: error.message }, error.status);
  if (error instanceof z.ZodError) return answer({ error: "请检查提交的字段、长度与版本。" }, 400);
  if (error instanceof SyntaxError) return answer({ error: "请求格式有误。" }, 400);
  console.error("Workbench request failed", error);
  return answer({ error: "处理失败，请重试。" }, 500);
}

export async function GET(_request: NextRequest, context: Context) {
  const [resource, id, action, ...extra] = (await context.params).route;
  try {
    const current = await actor();
    if (resource === "session" && !id) return answer(session(current));
    if (action || extra.length) return answer({ error: "找不到接口。" }, 404);
    const store = await readStore();
    if (resource === "drafts") {
      if (!id) return answer({ drafts: draftsFor(store, current) });
      const draft = getDraft(store, current, z.uuid().parse(id));
      const receipts = draft.revisions.flatMap((revision) => store.receipts[revision.id] ? [store.receipts[revision.id]] : []);
      return answer({ draft, receipts });
    }
    if (resource === "jobs" && id) {
      const job = store.jobs[z.uuid().parse(id)];
      if (!job) return answer({ error: "找不到任务。" }, 404);
      return answer({ job, draft: getDraft(store, current, job.draftId) });
    }
    return answer({ error: "找不到接口。" }, 404);
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest, context: Context) {
  const [resource, id, action, ...extra] = (await context.params).route;
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    const expectedOrigin = host ? request.nextUrl.protocol + "//" + host : request.nextUrl.origin;
    if (origin && origin !== expectedOrigin) return answer({ error: "请求来源无效。" }, 403);
    const body = await request.json();
    if (resource === "session" && !id) {
      const chosen = demoActorSchema.parse(body.actor);
      const response = answer(session(chosen));
      response.cookies.set(cookieName, chosen, { httpOnly: true, sameSite: "strict", path: "/" });
      return response;
    }
    const current = await actor();
    if (resource === "content" && id === "jobs" && !action) {
      const input = inputSchema.parse(body);
      const { job } = await updateStore((store) => generate(store, current, input));
      return answer({ jobId: job.id }, 201);
    }
    if (resource === "drafts" && id && action && !extra.length) {
      const draftId = z.uuid().parse(id);
      const { revisionId } = versionBody.parse(body);
      if (action === "approve") return answer({ revision: await updateStore((store) => approve(store, current, draftId, revisionId)) });
      if (action === "revise") {
        const changes = revisionSchema.parse(body);
        return answer({ revision: await updateStore((store) => revise(store, current, draftId, revisionId, changes)) });
      }
      if (action === "deliver") return answer({ receipt: await updateStore((store) => deliver(store, current, draftId, revisionId)) });
    }
    return answer({ error: "找不到接口。" }, 404);
  } catch (error) {
    return apiError(error);
  }
}

