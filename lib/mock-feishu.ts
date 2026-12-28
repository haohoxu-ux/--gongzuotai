import { demoIdentities, projectOptions } from "./content-options.ts";

export const projects = [
  { ...projectOptions[0], facts: [
    { id: "my-27-steps", year: 2027, version: "v3", label: "准备事项", text: "先核对院校公布的项目要求，再准备学业及语言证明", source: "模拟飞书 · 马来西亚本科申请流程", expires: "2027-12-31" },
    { id: "my-27-cost", year: 2027, version: "v2", label: "费用说明", text: "预算应分别核对学费、住宿和生活开支，具体金额以院校发布为准", source: "模拟飞书 · 马来西亚留学费用核对表", expires: "2027-12-31" },
    { id: "my-26-old", year: 2026, version: "v1", label: "旧版流程", text: "查看上一申请年度的材料清单", source: "模拟飞书 · 2026 年版存档", expires: "2026-09-01" },
  ] },
  { ...projectOptions[1], facts: [
    { id: "path-27-steps", year: 2027, version: "v2", label: "项目核查", text: "查看项目招生简章，逐项确认升学路径、授予学位和适用条件", source: "模拟飞书 · 国际本科项目核查表", expires: "2027-12-31" },
    { id: "path-27-docs", year: 2027, version: "v1", label: "资料准备", text: "先整理学业材料和意向专业，再向项目方核对适用要求", source: "模拟飞书 · 国际本科咨询流程", expires: "2027-12-31" },
  ] },
];

const demoStyles = {
  sun: { style: "直接、有条理，先讲做法", source: "模拟飞书 · 孙老师口播范文 v2", topicLead: "先说家长最容易漏看的事", action: "把目标院校和意向专业写下来，按这份清单查一遍。" },
  xu: { style: "示例风格，先提问题，再给核对清单", source: "模拟飞书 · 徐老师写作示例 v1", topicLead: "准备申请时，哪些问题值得先查清楚？", action: "把已经核实的信息列出来，再标记需要向院校确认的问题。" },
  yang: { style: "温和、陪伴式，先从家长的问题切入", source: "模拟飞书 · 杨老师咨询范文 v1", topicLead: "如果你刚开始帮孩子做规划，先别急，我们从一个问题聊起", action: "可以先跟孩子聊聊偏好的方向，再一起核对手里的资料。" },
};

export const demoTeachers = demoIdentities.map((teacher) => ({ ...teacher, ...demoStyles[teacher.id] }));

