import { z } from "zod";

const counter = z.number().int().nonnegative();
const identity = {
  accountId: z.enum(["sun-douyin","sun-douyin-2"]),
  douyinId: z.string().regex(/^[a-zA-Z0-9._-]{1,64}$/),
  nickname: z.string().trim().min(1).max(80),
  capturedAt: z.iso.datetime({offset:true}),
};

export const publicProfile = z.strictObject({
  ...identity,
  source: z.enum(["public-profile","creator-center"]),
  shareUrl: z.url({protocol:/^https$/, hostname:/^v\.douyin\.com$/}).optional(),
  profileUrl: z.url({protocol:/^https$/, hostname:/^www\.douyin\.com$/}).refine(url => /^\/user\/[\w-]+$/.test(new URL(url).pathname)).optional(),
  fanIndex: counter.nullable().optional(),
  followers: counter.nullable(), following: counter.nullable(), likes: counter.nullable(), works: counter.nullable(),
});

const postInfo = {
  title: z.string().trim().min(1).max(2000),
  date: z.iso.date(),
  time: z.iso.time({precision:-1}),
};
const rate = z.number().min(0).max(100).nullable().optional();

export const creatorReport = z.strictObject({
  ...identity, source: z.literal("creator-center"),
  weekly: z.strictObject({
    from: z.iso.date(), to: z.iso.date(),
    views: counter, visits: counter, likes: counter, shares: counter, comments: counter,
    netFans: z.int(), changes: z.array(z.int()).length(6),
  }).refine(v => Date.parse(v.to) - Date.parse(v.from) === 6 * 86400000).optional(),
  restricted: z.array(z.strictObject(postInfo)).max(500).optional(),
  scheduled: z.array(z.strictObject(postInfo)).max(500).optional(),
  works: z.array(z.strictObject({
    ...postInfo, time: postInfo.time.optional(),
    bulletComments: counter.nullable().optional(), coverRate: rate, averageRatio: rate,
    swipeRate: rate, expandRate: rate, averageImages: z.number().nonnegative().nullable().optional(),
    completion: rate, skip2s: rate, gained: counter.nullable().optional(),
    views: counter.nullable(), likes: counter.nullable(),
    comments: counter.nullable(), shares: counter.nullable(), saves: counter.nullable(),
  })).max(500),
});

export function verifyReport(profile: z.infer<typeof publicProfile>, raw: unknown) {
  const report = creatorReport.parse(raw);
  if (report.accountId !== profile.accountId || report.douyinId !== profile.douyinId) throw new Error("创作者中心抖音号与登记账号不一致");
  return report;
}

export type Profile = z.infer<typeof publicProfile>;
export type Report = z.infer<typeof creatorReport>;
export type DouyinData = {profile: Profile; report: Report | null};

export const targetAccount = z.strictObject({douyinId: identity.douyinId});
export function verifyProfile(targetId: string, raw: unknown, slot="sun-douyin") {
  const profile = publicProfile.parse(raw);
  if (profile.accountId !== slot) throw new Error("快照与所选账号位不一致");
  if (profile.douyinId !== targetId) throw new Error("抖音号与指定的试点账号不一致");
  return profile;
}

export function verifySnapshot(targetId: string, raw: unknown, slot="sun-douyin") {
  const bundle = z.strictObject({profile:publicProfile, report:creatorReport}).parse(raw);
  const profile = verifyProfile(targetId, bundle.profile, slot);
  const report = verifyReport(profile, bundle.report);
  const rows = [...report.works, ...report.scheduled ?? [], ...report.restricted ?? []];
  const keys = rows.map(row => JSON.stringify([row.date, row.time, row.title]));
  if (new Set(keys).size !== rows.length) throw new Error("作品明细重复");
  if (profile.works !== null && rows.length > profile.works)
    throw new Error("作品明细超过后台记录数");
  return {profile, report};
}
