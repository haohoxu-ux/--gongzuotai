"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowDownRight, ArrowUpRight, BookOpen, ChartNoAxesCombined, ChevronLeft, ChevronRight, Orbit, Eye, Heart, MessageCircle, UserCheck, Trophy } from "lucide-react";
import { hasSnapshot, reviewEvidence, type Account, type Post, type DateRange } from "@/lib/accounts";
import { Empty, formatCount, Metric, shortDate } from "./common";
import { SolarSystem, workOrbit } from "./solar-system";
import { orbitCover, postCover, teacherPortrait } from "@/lib/orbit-art";

function Cover({ post, small = false }: { post: Post; small?: boolean }) {
  return <span className={"cover " + (small ? "cover-small" : "")} style={{ "--cover": post.color } as React.CSSProperties} aria-hidden="true">
    <Image src={postCover(post)} alt="" width={small ? 50 : 96} height={small ? 50 : 96} unoptimized draggable={false} />
  </span>;
}

function PostTimeline({ posts, selected, select }: { posts: Post[]; selected?: Post; select: (post: Post) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ back: false, forward: false });
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const measure = () => setEdges({
      back: element.scrollLeft > 2,
      forward: element.scrollWidth - element.scrollLeft - element.clientWidth > 2,
    });
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const available = event.deltaY < 0 ? element.scrollLeft : element.scrollWidth - element.scrollLeft - element.clientWidth;
      if (available <= 2) return;
      event.preventDefault();
      const multiplier = event.deltaMode === 1 ? 15 : event.deltaMode === 2 ? element.clientWidth : 1;
      element.scrollLeft += event.deltaY * multiplier;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      element.removeEventListener("scroll", measure);
      element.removeEventListener("wheel", wheel);
    };
  }, [posts.length]);

  useEffect(() => {
    const element = track.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const container = track.current;
    if (!element || !container) return;
    const item = element.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (item.right > bounds.right) container.scrollLeft += item.right - bounds.right + 8;
    if (item.left < bounds.left) container.scrollLeft -= bounds.left - item.left + 8;
  }, [selected?.id]);

  function scroll(direction: number) {
    const element = track.current;
    if (!element) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    element.scrollBy({ left: direction * Math.max(175, element.clientWidth * 0.62), behavior });
  }

  return <section className="panel timeline-panel">
    <div className="panel-head">
      <h2>作品时间线</h2>
      <div className="timeline-meta"><span className="small muted">{posts.length} 条作品</span>
        {posts.length > 0 && <div className="solar-control-buttons">
          <button type="button" className="icon-button" aria-label="向前滚动时间线" title="向前滚动时间线" disabled={!edges.back} onClick={() => scroll(-1)}><ChevronLeft size={17} /></button>
          <button type="button" className="icon-button" aria-label="向后滚动时间线" title="向后滚动时间线" disabled={!edges.forward} onClick={() => scroll(1)}><ChevronRight size={17} /></button>
        </div>}
      </div>
    </div>
    {posts.length ? <div ref={track} className="timeline" data-testid="post-timeline" aria-label="按发布时间排序的作品">
      {posts.map((post) => <button type="button" key={post.id} className="timeline-item" aria-label={"时间线作品：" + post.title} aria-pressed={post.id === selected?.id} onClick={() => select(post)}>
        <Cover post={post} small /><span><time dateTime={post.date}>{shortDate(post.date)} · {hasSnapshot(post) ? formatCount(post.views) : "待同步"}</time><strong>{post.title}</strong></span>
      </button>)}
    </div> : <p className="small muted">当前日期范围没有作品。</p>}
  </section>;
}

function Trend({ posts, selected, select, metric }: { posts: Post[]; selected?: Post; select: (post: Post) => void; metric: string }) {
  const visible = posts.filter(hasSnapshot);
  if (!visible.length) return <Empty title={posts.length ? "等待次日数据" : "这个账号暂无可复盘作品"} detail={posts.length ? "作品已发布，观察窗口结束后显示趋势。" : "当前日期范围没有作品，可切换账号或调整日期。"} />;
  const maximum = Math.max(5000, Math.ceil(Math.max(...visible.map((post) => post.views)) / 5000) * 5000);
  const plot = visible.map((post, index) => ({
    post, x: visible.length === 1 ? 50 : 7 + index * 86 / (visible.length - 1),
    y: 96 - post.views * 92 / maximum,
  }));
  const points = plot.map((point) => point.x + "," + point.y).join(" ");
  const emphasis = plot.find((point) => point.post.id === selected?.id);

  return <div className="chart" aria-label={metric + "按作品发布日期的趋势"}>
    <div className="chart-scale" aria-hidden="true">{[1, 0.75, 0.5, 0.25, 0].map((fraction) => <span key={fraction}>{formatCount(maximum * fraction)}</span>)}</div>
    <div className="chart-data">
      <div className="chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#72aeff" stopOpacity=".26" /><stop offset="100%" stopColor="#72aeff" stopOpacity="0" /></linearGradient></defs>
          {[4, 27, 50, 73, 96].map((y) => <line key={y} x1="0" y1={y} x2="100" y2={y} className="grid-line" vectorEffect="non-scaling-stroke" />)}
          <polygon points={plot[0].x + ",96 " + points + " " + plot.at(-1)!.x + ",96"} fill="url(#chart-fill)" />
          <polyline points={points} fill="none" stroke="var(--accent)" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
          {emphasis && <line x1={emphasis.x} x2={emphasis.x} y1="0" y2="96" stroke="var(--warning)" strokeWidth="1" opacity=".65" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        </svg>
        {plot.map(({ post, x, y }) => <button type="button" className="chart-point" key={post.id} style={{ left: x + "%", top: y + "%" }}
          aria-label={"趋势作品：" + post.title} aria-pressed={post.id === selected?.id} title={post.title + " · " + formatCount(post.views)}
          onClick={() => select(post)}><span /></button>)}
      </div>
      <div className="chart-dates" aria-hidden="true">{plot.map(({ post, x }) => <span key={post.id} style={{ left: x + "%" }}>{shortDate(post.date)}</span>)}</div>
    </div>
  </div>;
}

function Details({ post, posts, metric, select }: { post: Post; posts: Post[]; metric: string; select: (post: Post) => void }) {
  const active = hasSnapshot(post);
  const { samples, median } = reviewEvidence(post, posts);
  const percent = active && median ? Math.round((post.views / median - 1) * 100) : null;
  const Icon = (percent ?? 0) >= 0 ? ArrowUpRight : ArrowDownRight;
  return <>
    <div className="work-preview"><Cover post={post} /><div><h3>{post.title}</h3><p>{shortDate(post.date)} 发布 · {post.topic}</p></div></div>
    <dl className="detail-rows work-metrics">
      <div><dt>{metric}</dt><dd>{active ? formatCount(post.views) : "待同步"}</dd></div>
      <div><dt>互动</dt><dd>{active ? formatCount(post.interactions) : "待同步"}</dd></div>
      <div><dt>咨询归因</dt><dd>{active && post.verifiedLeads !== null ? post.verifiedLeads + " 条已核实" : "待核实"}</dd></div>
      <div><dt>流量来源</dt><dd>{post.traffic ?? "当前样本未提供"}</dd></div>
    </dl>
    <p className="observed small muted">数据观察时间 {active ? post.observed + " 北京时间" : "观察窗口未结束"}</p>
    <div className="review-note">
      <h4><ChartNoAxesCombined size={16} />复盘分析 <span className="small muted">本地规则</span></h4>
      <p>{percent === null ? active ? "有效同期样本不足，暂时无法比较表现。" : "待获取次日数据后再比较作品表现。" :
        <><Icon size={16} />{percent === 0 ? "与同类作品同期中位数相同" : (percent > 0 ? "高于" : "低于") + "同类作品同期中位数 " + Math.abs(percent) + "%"}</>}</p>
      {percent !== null && <p className="small muted">流量变化的原因需要结合选题和平台流量来源核实。</p>}
      {samples.length > 0 && <details>
        <summary><BookOpen size={14} />对比依据 · {samples.length} 条样本</summary>
        <p className="small muted">{shortDate(samples[0].date)} 至 {shortDate(samples.at(-1)!.date)}{median !== null ? " · 中位数 " + formatCount(median) : ""}</p>
        <ul>{samples.map((sample) => <li key={sample.id}><button type="button" onClick={() => select(sample)}>{sample.title}</button><span>{formatCount(sample.views)}</span></li>)}</ul>
      </details>}
    </div>
  </>;
}

export function PostReview({ account, posts, selected, select, range, messages, added }: {
  account: Account; posts: Post[]; selected?: Post; select: (post: Post) => void; range: DateRange; messages: number; added: number;
}) {
  const [mode, setMode] = useState<"solar" | "trend">("solar");
  const metric = account.platform === "小红书" ? "次日阅读" : "次日播放";
  const snapshots = posts.filter(hasSnapshot);
  const peak = Math.max(1, ...snapshots.map((post) => post.views));
  const best = snapshots.find(item => item.views === peak);
  const hasActivityCoverage = account.sample;
  return <>
    <div className="dashboard-grid review-grid">
      <section className="panel summary-panel" aria-label="账号指标">
        <div className="metric-group">
          <Metric icon={Eye} label={metric + "合计"} value={snapshots.length ? formatCount(snapshots.reduce((total, post) => total + post.views, 0)) : "—"} />
          <Metric icon={Heart} label="互动" value={snapshots.length ? formatCount(snapshots.reduce((total, post) => total + post.interactions, 0)) : "—"} />
          <Metric icon={MessageCircle} label="新增私信" value={hasActivityCoverage ? formatCount(messages) : "—"} />
          <Metric icon={UserCheck} label="已确认添加" value={hasActivityCoverage ? formatCount(added) : "—"} tone="accent-text" />
        </div>
      </section>
      {!posts.length ? <section className="panel review-empty"><Empty title="这个账号暂无可复盘作品"
        detail={account.sample ? "当前日期范围没有作品，请调整统计周期。" : "等待账号授权后同步作品，也可以先切换账号查看演示样本。"} /></section> : <>
      <section className="panel trend-panel solar-review-panel">
        <div className="panel-head">
          <div><h2>{mode === "solar" ? "作品太阳系" : metric + "趋势"}</h2>
            <p className="small muted">{mode === "solar" ? "星球大小代表" + metric + " · " + posts.length + " 条作品" : "按作品发布日期 · " + shortDate(range.from) + " 至 " + shortDate(range.to)}</p></div>
          <div className="view-switch" aria-label="作品显示方式">
            <button type="button" aria-pressed={mode === "solar"} onClick={() => setMode("solar")}><Orbit size={16} />太阳系</button>
            <button type="button" aria-pressed={mode === "trend"} onClick={() => setMode("trend")}><ChartNoAxesCombined size={16} />趋势</button>
          </div>
        </div>
        {mode === "trend" ? <Trend posts={posts} selected={selected} select={select} metric={metric} /> :
          <SolarSystem key={account.id} label="作品太阳系" hubLabel={account.name}
            hub={<Image src={orbitCover(teacherPortrait[account.teacherId])} alt="" width={84} height={84} unoptimized draggable={false} />}
            select={(id) => { const post = posts.find((item) => item.id === id); if (post) select(post); }}
            planets={posts.map((post, index) => ({
              id: post.id, orbit: workOrbit(index), title: post.title, color: post.color, selected: post.id === selected?.id,
              label: "作品星球：" + post.title,
              caption: hasSnapshot(post) ? formatCount(post.views) : "待同步",
              size: hasSnapshot(post) ? 37 + Math.sqrt(post.views / peak) * 24 : 36,
              face: <Image src={postCover(post)} alt="" width={68} height={68} unoptimized draggable={false} />,
            }))} />}
      </section>
      <aside className="panel work-panel" aria-live="polite">
        <div className="panel-head"><h2>作品详情</h2>
          {best && <button className="peak" aria-pressed={selected?.id === best.id} onClick={() => select(best)}><Trophy size={15}/>查看最高{metric.slice(2)}</button>}
        </div>
        {selected ? <Details key={selected.id} post={selected} posts={posts} select={select} metric={metric} /> :
          <Empty title="暂无作品详情" detail="有作品后可从趋势图或时间线选择。" />}
      </aside>
      </>}
    </div>
    {posts.length > 0 && <PostTimeline posts={posts} selected={selected} select={select} />}
  </>;
}

