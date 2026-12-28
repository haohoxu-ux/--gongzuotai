export const demoDate = "2026-12-07";
export const syncedAt = "2026-12-07 16:45";
export const platforms = ["抖音", "小红书", "视频号"] as const;
export const teachers = [
  { id: "sun", name: "孙老师", initial: "孙", color: "#4ee1bd" },
  { id: "xu", name: "徐老师", initial: "徐", color: "#82bafb" },
  { id: "yang", name: "杨老师", initial: "杨", color: "#9f9df6" },
] as const;
export const statuses = ["已连接", "已导入", "授权过期", "手工维护", "待授权", "拉取失败", "无数据"] as const;
export type TeacherId = (typeof teachers)[number]["id"];
export type Account = {
  id: string;
  teacherId: TeacherId;
  name: string;
  platform: (typeof platforms)[number];
  number?: 1 | 2;
  business: string;
  status: (typeof statuses)[number];
  sample?: boolean;
  pending: number;
  unreplied: number;
  verify: number;
};
export const accounts: Account[] = [
  { id: "sun-douyin", number: 1, teacherId: "sun", name: "孙老师", platform: "抖音", business: "国际本科", status: "待授权", sample: true, pending: 2, unreplied: 3, verify: 4 },
  { id: "sun-red", number: 1, teacherId: "sun", name: "孙老师", platform: "小红书", business: "马来西亚留学", status: "待授权", sample: true, pending: 0, unreplied: 1, verify: 1 },
  { id: "xu-wechat", teacherId: "xu", name: "徐老师", platform: "视频号", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "xu-douyin", teacherId: "xu", name: "徐老师", platform: "抖音", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "yang-red", teacherId: "yang", name: "杨老师", platform: "小红书", business: "马来西亚留学", status: "待授权", sample: true, pending: 0, unreplied: 1, verify: 2 },
  { id: "yang-wechat", teacherId: "yang", name: "杨老师", platform: "视频号", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "xu-red", teacherId: "xu", name: "徐老师", platform: "小红书", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "sun-wechat", teacherId: "sun", name: "孙老师", platform: "视频号", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "yang-douyin", teacherId: "yang", name: "杨老师", platform: "抖音", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "sun-douyin-2", number: 2, teacherId: "sun", name: "孙老师", platform: "抖音", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
  { id: "sun-red-2", number: 2, teacherId: "sun", name: "孙老师", platform: "小红书", business: "待配置", status: "待授权", pending: 0, unreplied: 0, verify: 0 },
];

export function slotLabel(a: Account) {
  return a.platform + (a.number ? " " + a.number + " 号" : "");
}

export function teacherAccounts(teacher: TeacherId) {
  return platforms.flatMap(platform=>accounts.filter(a=>a.teacherId===teacher && a.platform===platform));
}

// Preserve the original rule keys and daily CSV filenames for existing slots.
export const channels = [...platforms,"抖音2号","小红书2号"] as const;
export function channelOf(a: Account): (typeof channels)[number] {
  return a.number===2 ? (a.platform==="抖音"?"抖音2号":"小红书2号") : a.platform;
}

export function teacherFor(id: TeacherId) {
  return teachers.find((teacher) => teacher.id === id)!;
}

export type DateRange = { from: string; to: string };
const dateIsValid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export function rangeDates(period: string, from: string, to: string): DateRange {
  if (period === "custom" && dateIsValid(from) && dateIsValid(to) && from <= to) return { from, to };
  const offset = period === "today" ? 0 : period === "30" ? 29 : 6;
  const start = new Date(demoDate);
  start.setUTCDate(start.getUTCDate() - offset);
  return { from: start.toISOString().slice(0, 10), to: demoDate };
}

export type Post = {
  id: string;
  accountId: string;
  date: string;
  title: string;
  topic: string;
  color: string;
  views: number;
  interactions: number;
  observed: string;
  verifiedLeads: number | null;
  traffic: string | null;
};
const samplePosts = [
  ["2026-12-01", "选专业前先问这三个问题", "选校与规划", "#78a4c5", 6500],
  ["2026-12-02", "学位认证需要注意什么", "选校与规划", "#62acbb", 9800],
  ["2026-12-03", "不同国际本科项目怎么比", "选校与规划", "#9190d4", 7500],
  ["2026-12-04", "做留学预算要算哪些费用", "选校与规划", "#608eaf", 18400],
  ["2026-12-05", "国际本科怎么选", "选校与规划", "#4ee1bd", 24200],
  ["2026-12-06", "家长最关心的三个问题", "选校与规划", "#ac8ac4", 17300],
  ["2026-12-07", "这个月怎么安排申请准备", "选校与规划", "#d29f78", 0],
] as const;
const extraPosts = [
  ["2026-11-24", "准备申请前，先梳理目标", "选校与规划", "#78a4c5", 5200],
  ["2026-11-29", "申请材料从哪里开始整理", "选校与规划", "#62acbb", 5800],
] as const;
const posts: Post[] = accounts.flatMap((account, index) => {
  if (!account.sample) return [];
  const featured = account.id === "sun-douyin";
  const source = featured ? [...extraPosts, ...samplePosts] : samplePosts.slice(index % 3, index % 3 + 3);
  return source.map(([date, title, topic, color, views], position) => {
    const observed = new Date(Date.parse(date) + 86_400_000);
    const actualViews = account.id === "yang-red" && position === 0 ? 0 : Math.round(views / (index + 1));
    return {
      id: account.id + "-" + date, accountId: account.id, date, title, topic, color,
      views: actualViews,
      interactions: Math.round(actualViews / 50),
      observed: observed.toISOString().slice(0, 10) + " 00:00",
      verifiedLeads: position % 3 === 0 ? 1 : null,
      traffic: featured && date === "2026-12-05" ? "推荐页 72% · 搜索 18% · 主页 10%" : null,
    };
  });
});

export function postsInRange(accountId: string, { from, to }: DateRange) {
  return posts.filter((post) => post.accountId === accountId && post.date >= from && post.date <= to);
}

export function hasSnapshot(post: Post) {
  return post.observed.slice(0, 10) <= demoDate;
}

export function reviewEvidence(post: Post, visiblePosts: Post[]) {
  const samples = visiblePosts.filter((sample) => sample.accountId === post.accountId &&
    sample.date < post.date && sample.topic === post.topic && hasSnapshot(sample)).slice(-10);
  const values = samples.map((item) => item.views).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median = values.length < 2 ? null : (values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2;
  return { samples, median };
}

export const dailyActivity = accounts.flatMap((account, index) => {
  if (!account.sample) return [];
  return [demoDate, "2026-12-05", "2026-12-03", "2026-11-29"].map((date, day) => ({
    accountId: account.id, date,
    messages: Math.max(0, 14 - index * 2 - day),
    added: Math.max(0, 3 - Math.floor(index / 2) - day),
  }));
});

export function metricsFor(accountIds: string[], range: DateRange) {
  const activeAccounts = accounts.filter((account) => accountIds.includes(account.id));
  const activity = dailyActivity.filter((row) => accountIds.includes(row.accountId) && row.date >= range.from && row.date <= range.to);
  return {
    published: accountIds.reduce((total, id) => total + postsInRange(id, range).length, 0),
    pending: activeAccounts.reduce((total, row) => total + row.pending, 0),
    messages: activity.reduce((total, row) => total + row.messages, 0),
    unreplied: activeAccounts.reduce((total, row) => total + row.unreplied, 0),
    verify: activeAccounts.reduce((total, row) => total + row.verify, 0),
    added: activity.reduce((total, row) => total + row.added, 0),
  };
}

