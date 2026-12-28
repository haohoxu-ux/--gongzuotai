"use client";
import {slotLabel} from "@/lib/accounts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ClipboardCopy, FileText, History, Search, PenLine, ArrowUpRight, Send, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { accounts } from "@/lib/accounts";
import type { Draft, DraftInput, Job, Receipt, Revision } from "@/lib/content";
import { contentTypes, demoIdentities, intakeYears, projectOptions, type DemoActor, type DraftType } from "@/lib/content-options";
import { localTime } from "./common";

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch("/api/" + path, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "处理失败，请重试。");
  return data as T;
}

function configFor(actor: DemoActor): DraftInput {
  return {
    teacherId: actor, accountId: accounts.find((account) => account.teacherId === actor)!.id,
    projectId: projectOptions[0].id, intakeYear: 2027, type: "script", brief: "",
  };
}

const prompts = [
  { type: "script", title: "申请流程口播", brief: "申请流程、材料准备、时间安排" },
  { type: "note", title: "家长收藏清单", brief: "材料、费用、住宿" },
  { type: "idea", title: "选校问答选题", brief: "专业选择、学位认证、申请条件" },
] as const;
function handoff(actor: DemoActor) {
  const next = configFor(actor);
  const params = new URLSearchParams(window.location.search);
  const account = accounts.find(item => item.id === params.get("account") && item.teacherId === actor);
  if (account) {
    next.accountId = account.id;
    next.brief = (params.get("brief") || "").slice(0,160);
    if (account.business === "国际本科") next.projectId = "pathway";
    if (account.platform === "小红书") next.type = "note";
  }
  return next;
}

export function WritingDesk() {
  const editor = useRef<HTMLElement>(null);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState(() => configFor("sun"));
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [edits, setEdits] = useState({ title: "", body: "" });
  const [busy, setBusy] = useState("loading");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [style, setStyle] = useState("");
  const current = draft?.revisions.at(-1);
  const dirty = !!current && (current.title !== edits.title || current.body !== edits.body);

  const visibleDrafts=drafts.filter(d=>d.input.accountId===input.accountId);
  const results = visibleDrafts.filter(d => d.revisions.at(-1)?.title.includes(search.trim()));
  useEffect(() => {
    if (!dirty) return;
    const guard = (e: Event) => {
      if (e.type === "beforeunload" || !window.confirm("稿件尚未保存，确定要离开吗？")) e.preventDefault();
    };
    window.addEventListener("desk:leave", guard);
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("desk:leave", guard);
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty]);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2600);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const target = accounts.find(item => item.id === new URLSearchParams(window.location.search).get("account"));
        const { actor, style } = await call<{ actor: DemoActor; style: string }>("session", target ? {actor:target.teacherId} : undefined);
        if (!live) return;
        const result = await call<{ drafts: Draft[] }>("drafts");
        if (!live) return;
        setInput(handoff(actor));
        setStyle(style);
        setDrafts(result.drafts.filter(d=>d.input.teacherId===actor));
      } catch (cause) {
        if (live) setError((cause as Error).message);
      } finally {
        if (live) setBusy("");
      }
    })();
    return () => { live = false; };
  }, []);

  function show(next?: Draft, receipts: Receipt[] = []) {
    const version = next?.revisions.at(-1);
    if (next && next.id !== draft?.id) {
      setInput(next.input);
      requestAnimationFrame(() => editor.current?.scrollIntoView({ block: "nearest" }));
    }
    setDraft(next);
    setEdits({ title: version?.title ?? "", body: version?.body ?? "" });
    setReceipt(receipts.find((item) => item.revisionId === version?.id));
  }

  async function perform(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError("");
    setFeedback("");
    try { await action(); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(""); }
  }

  const canDiscard = () => !dirty || window.confirm("当前稿件有未保存修改，继续会放弃这些修改。");
  const refresh = async () => setDrafts((await call<{ drafts: Draft[] }>("drafts")).drafts);
  const chooseActor = (actor: DemoActor) => {
    if (!canDiscard()) return;
    void perform("identity", async () => {
      const session = await call<{ actor: DemoActor; style: string }>("session", { actor });
      setInput(handoff(session.actor));
      window.history.replaceState(null, "", "/content?account="+handoff(session.actor).accountId);
      setSearch("");
      setStyle(session.style);
      show();
      setDrafts([]);
      await refresh();
    });
  };

  function generateDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canDiscard()) return;
    void perform("generate", async () => {
      const { jobId } = await call<{ jobId: string }>("content/jobs", input);
      const result = await call<{ job: Job; draft: Draft }>("jobs/" + jobId);
      show(result.draft);
      setSearch("");
      setFeedback("稿件已生成");
      await refresh();
    });
  }

  function selectDraft(id: string) {
    if (draft?.id === id || !canDiscard()) return;
    void perform("draft", async () => {
      const result = await call<{ draft: Draft; receipts: Receipt[] }>("drafts/" + id);
      show(result.draft, result.receipts);
    });
  }

  function act(action: "revise" | "approve" | "deliver") {
    if (!draft || !current) return;
    const endpoint = "drafts/" + draft.id + "/" + action;
    void perform(action, async () => {
      if (action === "deliver") {
        const result = await call<{ receipt: Receipt }>(endpoint, { revisionId: current.id });
        setReceipt(result.receipt);
        setFeedback("已获得模拟回执");
      } else {
        const data = action === "revise" ? { revisionId: current.id, ...edits } : { revisionId: current.id };
        const { revision } = await call<{ revision: Revision }>(endpoint, data);
        const revisions = action === "revise" && revision.id !== current.id ? [...draft.revisions, revision] : [...draft.revisions.slice(0, -1), revision];
        show({ ...draft, revisions }, receipt ? [receipt] : []);
        setFeedback(action === "revise" ? "新版本已保存" : "当前版本已审核");
        await refresh();
      }
    });
  }

  const reviewNeeded = !!current?.warnings.some((warning) => warning.includes("缺少"));

  return <main id="main" className="shell content-shell">
    <div className="page-head">
      <div><h1>写文案</h1><p>本地模拟生成 · 审核后可模拟推送至飞书</p></div>
      <label className="account-switch"><span className="small muted">试用身份</span>
        <select aria-label="试用身份" disabled={!!busy} value={input.teacherId} onChange={(event) => chooseActor(event.target.value as DemoActor)}>
          {demoIdentities.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
    </div>
    <div className="writing-grid">
      <aside className="writing-sidebar">
        <section className="panel composer-panel">
          <h2><Sparkles size={18} />生成配置</h2>
          <form onSubmit={generateDraft}><fieldset disabled={!!busy} className="composer-form">
            <label>账号<select value={input.accountId} onChange={event=>{
              if(!canDiscard())return;
              const id=event.target.value;
              setInput({ ...input, accountId: id });show();setSearch("");
              window.history.replaceState(null,"","/content?account="+id);
            }}>{accounts.filter((account) => account.teacherId === input.teacherId).map((account) => <option key={account.id} value={account.id}>{account.name} · {slotLabel(account)}</option>)}</select></label>
            <label>项目<select value={input.projectId} onChange={(event) => setInput({ ...input, projectId: event.target.value })}>{projectOptions.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
            <div className="form-pair">
              <label>招生年份<select value={input.intakeYear} onChange={(event) => setInput({ ...input, intakeYear: Number(event.target.value) })}>{intakeYears.map((year) => <option key={year}>{year}</option>)}</select></label>
              <label>内容类型<select value={input.type} onChange={(event) => setInput({ ...input, type: event.target.value as DraftType })}>{Object.entries(contentTypes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            </div>
            <label>创作重点 <span className="muted">（可选）</span><textarea value={input.brief} maxLength={160} rows={2} placeholder="例如：费用、住宿、材料准备" onChange={(event) => setInput({ ...input, brief: event.target.value })} /></label>
            {style && <p className="style-hint small muted">写作风格 · {style}</p>}
            <button type="submit" className="button primary" disabled={!!busy}><Sparkles size={17} />{busy === "generate" ? "正在生成…" : "生成稿件"}</button>
          </fieldset></form>
        </section>
        <section className="panel history-panel">
          <h2><History size={17} />我的稿件 <span className="count small">{visibleDrafts.length}</span></h2>
          {visibleDrafts.length > 0 && <label className="search-box"><Search size={16}/><input type="search" aria-label="搜索稿件" value={search} onChange={e => setSearch(e.target.value)} placeholder="按标题查找稿件"/></label>}
          {visibleDrafts.length > 0 && !results.length && <p className="muted small">没有匹配的稿件</p>}
          {visibleDrafts.length ? <ul className="history-list">{results.map((item) => <li key={item.id}><button type="button" disabled={!!busy} aria-pressed={item.id === draft?.id} onClick={() => selectDraft(item.id)}><FileText size={15} /><span>{item.revisions.at(-1)?.title}<small>{contentTypes[item.input.type]} · {item.input.intakeYear} · 第 {item.revisions.length} 版 · {item.revisions.at(-1)?.approvedAt ? "已审核" : "草稿"}</small></span></button></li>)}</ul> :
            <p className="small muted">{busy === "loading" ? "正在加载…" : "当前身份还没有稿件"}</p>}
        </section>
      </aside>
      <section ref={editor} className="panel editor-panel" data-testid="draft-editor" data-draft-id={draft?.id}>
        <div className="panel-head"><h2><PenLine size={18}/> 稿件预览</h2>{draft && current && <span className={"editor-state " + (dirty ? "warn-text" : current.approvedAt ? "accent-text" : reviewNeeded ? "warn-text" : "muted")}>{dirty ? "修改未保存" : current.approvedAt ? "已审核" : reviewNeeded ? "待核验" : "待审核"}</span>}</div>
        {error && <p role="alert" className="notice error-notice"><TriangleAlert size={17} />{error}</p>}
        <div className="feedback" role="status">{feedback}</div>
        {current && draft ? <>
          <div className="draft-meta small muted">{slotLabel(accounts.find(item => item.id === draft.input.accountId)!)} · {contentTypes[draft.input.type]} · {draft.project} · {draft.input.intakeYear} 年 · 第 {draft.revisions.length} 版</div>
          {draft.input.brief && <p className="draft-meta small muted">创作重点 · {draft.input.brief}</p>}
          {current.warnings.length > 0 && <ul className="draft-warnings">{current.warnings.map((warning) => <li key={warning}><TriangleAlert size={16} />{warning}</li>)}</ul>}
          <fieldset disabled={!!busy} className="draft-fields">
            <label>标题<input maxLength={120} value={edits.title} onChange={(event) => setEdits({ ...edits, title: event.target.value })} /></label>
            <div><span className="field-label">开头</span><p>{current.hook}</p></div>
            <label>正文<textarea maxLength={5000} rows={5} value={edits.body} onChange={(event) => setEdits({ ...edits, body: event.target.value })} /></label>
            <div><span className="field-label">结尾引导</span><p>{current.action}</p></div>
          </fieldset>
          <p className="length small muted">{edits.body.length} / 5000 字</p>
          {draft.revisions.length > 1 && <details className="versions"><summary>历史版本 · {draft.revisions.length - 1} 版</summary>
            {draft.revisions.slice(0,-1).map((r, i) => <details key={r.id}><summary>第 {i+1} 版 · {localTime(r.createdAt)}</summary>
              <strong>{r.title}</strong><p>{r.body}</p>
              <button type="button" className="button secondary" disabled={!!busy} onClick={() => {if (canDiscard()) setEdits({title:r.title, body:r.body});}}>载入编辑区</button>
            </details>)}</details>}
          <section className="source-panel">
            <h3>事实出处</h3>
            {current.claims.length ? <ul>{current.claims.map((claim) => <li key={claim.factId}>
              <details><summary>{claim.label} <span>{claim.source}</span></summary><p>{claim.text}</p><p className="small muted">{claim.factId} · {claim.version} · 适用 {claim.year} 年 · 有效至 {claim.expires}</p></details>
            </li>)}</ul> : <p className="small muted">当前稿件没有可引用的有效事实。</p>}
            <p className="small muted">风格资料 · {current.styleSource}</p>
          </section>
          {receipt && !dirty && <div className="receipt" data-testid="receipt"><Check size={18} /><div><strong>模拟推送已回执</strong><p>{receipt.recipient} · {localTime(receipt.sentAt)}</p><code>{receipt.id}</code></div></div>}
          <div className="editor-actions">
            <button type="button" className="button secondary" disabled={!!busy} onClick={() => void perform("copy", async () => {
              await navigator.clipboard.writeText([edits.title, current.hook, edits.body, current.action].join("\n\n"));
              setFeedback("已复制文案");
            })}><ClipboardCopy size={16} />复制文案</button>
            <button type="button" className="button secondary" disabled={!!busy || !dirty || !edits.title.trim() || !edits.body.trim()} onClick={() => act("revise")}>保存新版本</button>
            <button type="button" className="button secondary" disabled={!!busy || dirty || reviewNeeded || !!current.approvedAt} onClick={() => act("approve")}><Check size={17} />审核通过</button>
            {!dirty && current.approvedAt && <Link className="button primary" href={"/accounts/"+draft.input.accountId+"/publish?draft="+draft.id+"&revision="+current.id}><Send size={16}/>新建发布计划</Link>}
            <button type="button" className="button secondary" disabled={!!busy || dirty || !current.approvedAt} onClick={() => act("deliver")}><Send size={16} />模拟飞书推送</button>
          </div>
        </> : <div className="starters">
          <Sparkles size={32}/><h3>从一个选题开始</h3><p>选择示例填入创作重点，也可以自己写。</p>
          {prompts.map(prompt => <button key={prompt.type} type="button" disabled={!!busy} aria-pressed={input.brief === prompt.brief && input.type === prompt.type} onClick={() => {
            setInput({...input, type: prompt.type, brief: prompt.brief});
            document.querySelector(".composer-form textarea")?.scrollIntoView({block:"nearest"});
            setFeedback("已填入创作重点");
          }}><span>{prompt.title}<small>{prompt.brief}</small></span><ArrowUpRight size={17}/></button>)}
        </div>}
      </section>
    </div>
  </main>;
}

