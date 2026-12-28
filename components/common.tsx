"use client";
import type { ReactNode } from "react";
import Image from "next/image";
import { orbitCover, teacherPortrait } from "@/lib/orbit-art";
import { CircleDashed, BookOpen, Music2, Video, type LucideIcon } from "lucide-react";
import { teacherFor, type Account } from "@/lib/accounts";

export function Avatar({ account, size = "" }: { account: Account; size?: string }) {
  const teacher = teacherFor(account.teacherId);
  return <span aria-hidden="true" className={"avatar " + size} style={{ "--avatar": teacher.color } as React.CSSProperties}><Image src={orbitCover(teacherPortrait[teacher.id])} width={54} height={54} unoptimized alt="" /></span>;
}

export function PlatformBadge({ platform }: { platform: Account["platform"] }) {
  const Icon = platform === "抖音" ? Music2 : platform === "小红书" ? BookOpen : Video;
  return <span className={"platform-icon platform-" + (platform === "抖音" ? "dy" : platform === "小红书" ? "red" : "wx")} aria-hidden="true">
    <Icon size={12} strokeWidth={2.4} />
  </span>;
}

export function Status({ value }: { value: Account["status"] }) {
  const type = value === "已连接" || value === "已导入" ? "good" : value === "授权过期" || value === "拉取失败" ? "bad" : value === "手工维护" || value === "待授权" ? "warn" : "neutral";
  return <span className={"status " + type}><span />{value}</span>;
}

export function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="empty"><CircleDashed size={34} aria-hidden="true" /><strong>{title}</strong><p>{detail}</p></div>;
}

export function Metric({ label, value, tone = "", onClick, pressed, icon: Icon }: { pressed?: boolean; icon?: LucideIcon; label: string; value: ReactNode; tone?: string; onClick?: () => void }) {
  const interior = <><span>{Icon && <Icon size={15}/>}{label}</span><strong className={tone}>{value}</strong></>;
  return onClick ? <button type="button" className="metric metric-action" aria-pressed={pressed} onClick={onClick}>{interior}</button> : <div className="metric">{interior}</div>;
}

export const formatCount = (value: number) => new Intl.NumberFormat("zh-CN").format(value);
export const shortDate = (date: string) => date.slice(5).replace("-", "/");
export const localTime = (date: string) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }).format(new Date(date));

export function changeQuery(params: { toString(): string }, updates: Record<string, string | undefined>) {
  const query = new URLSearchParams(params.toString());
  for (const [key, value] of Object.entries(updates)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  return query;
}

export function DateControls({ params, change }: { params: { get(key: string): string | null }; change: (updates: Record<string, string>) => void }) {
  const period = params.get("period") || "7";
  return <>
    <label className="sr-only" htmlFor="period">统计周期</label>
    <select id="period" value={period} onChange={(event) => change({ period: event.target.value })}>
      <option value="today">今日</option><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="custom">自定义日期</option>
    </select>
    {period === "custom" && <>
      <input aria-label="开始日期" type="date" value={params.get("from") || ""} max={params.get("to") || undefined} onChange={(event) => change({ from: event.target.value })} />
      <input aria-label="结束日期" type="date" value={params.get("to") || ""} min={params.get("from") || undefined} onChange={(event) => change({ to: event.target.value })} />
    </>}
  </>;
}

