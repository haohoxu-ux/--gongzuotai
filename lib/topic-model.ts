import {splitCaption,uniqueTopics} from "./topics.ts";

// Match complete phrases. The first topic is the most specific one for each group.
const examples=[
  ["马来西亚留学 马来西亚本科 大马留学 马来亚大学 马来西亚大学 马来西亚申请","马来西亚留学 留学规划"],
  ["马诺 诺丁汉大学马来西亚分校","马诺 马来西亚留学 诺丁汉大学"],
  ["国际本科 国际项目 2+2 3+1 1+3 4+0 3+0 海外本科","国际本科 升学规划 择校指南"],
  ["中外合作办学 中外合办 合作办学 双学位","中外合作办学 国际本科 升学规划"],
  ["留学申请 留学规划 出国留学 留学中介 留学选校 留学避坑","留学申请 留学规划 选校攻略"],
  ["留学费用 留学预算 留学学费 留学生活费","留学费用 留学预算"],
  ["本科申请 本科申请材料 本科入学要求","本科申请 申请攻略"],
  ["高考 高考分数 高考成绩 高考后 高考生 高考志愿 本科线 低分升学","高考 升学规划 高考生"],
  ["志愿填报 填志愿 报志愿 平行志愿 高考志愿 冲稳保 滑档 退档","志愿填报 高考志愿 择校指南"],
  ["选专业 专业选择 热门专业 大学专业 就业前景 冷门专业 转专业","专业选择 就业方向 升学规划"],
  ["国际学校 国际高中 国际课程 国际班 择校","择校指南 国际教育"],
  ["中考成绩 中考志愿 普高 职高 初升高 中考分流","中考 高中择校 升学规划"],
  ["雅思 托福 语言成绩 语言班 英语要求 免雅思","语言考试 留学准备"],
  ["学历认证 教留服 留服认证 学历认可 学位认证 回国认证","学历认证 留学回国"],
  ["考研 研究生 硕士申请 读研 研究生申请 保研","读研规划 研究生 升学规划"],
  ["港校 香港留学 香港本科 港澳升学 香港大学","香港留学 港澳升学"],
  ["英国留学 英国本科 英国大学 英本申请","英国留学 留学申请"],
  ["新加坡留学 新加坡本科 新加坡大学","新加坡留学 留学申请"],
  ["澳洲留学 澳大利亚留学 澳洲本科 澳洲大学","澳洲留学 留学申请"],
  ["校园生活 宿舍 食堂 校园探访 大学生活 校园实拍 探校","校园生活 探校"],
  ["专升本 专科升本科 大专升学 专科生","专升本 升学规划"],
  ["奖学金","奖学金"],
  ["学费","学费"],
  ["留学","留学"],
  ["短视频 口播视频","短视频创作"],
  ["口播","口播"],
  ["提示词 prompt","提示词"],
  ["大模型 语言模型","大模型"],
  ["智能体 agent","智能体"],
  ["私有化部署","私有化部署"],
  ["本地部署","本地部署"],
  ["工作流 workflow","工作流"],
  ["自媒体","自媒体运营"],
  ["直播带货","直播带货"],
  ["电气自动化","电气自动化"],
  ["电气图纸 电气原理图","电气识图"],
  ["plc","PLC"],
  ["autocad","AutoCAD"],
  ["剪映","剪映"],
  ["小红书","小红书"],
  ["抖音","抖音"],
  ["视频号","视频号"],
];

const actions:[RegExp,string,string][]=[
  [/文案|广告语|宣传语/,"AI写作","文案创作"],
  [/写作|写文章|写稿|写脚本|写小作文/,"AI写作","写作"],
  [/剪辑|剪视频|剪片/,"AI剪辑","视频剪辑"],
  [/生成视频|做视频|文生视频|图生视频|视频生成/,"AI视频","视频制作"],
  [/绘画|画图|生图|生成图片|画画|文生图/,"AI绘画","绘画"],
  [/编程|写代码|写程序/,"AI编程","编程"],
  [/配音|声音克隆/,"AI配音","配音"],
  [/做ppt|生成ppt|制作ppt/,"AI办公","PPT制作"],
];
const tools=["ChatGPT","DeepSeek","Claude","豆包","通义千问","Kimi","Gemini"];
const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().trim();
const series=(s:string)=>normalize(s).replace(/\s*第[一二三四五六七八九十百\d]+[集期讲篇]$/,"");
const phrases=examples.map(([words,tags])=>({words:words.split(" "),tags:tags.split(" ")}));

function matches(text:string,word:string){
  return /^[a-z]/.test(word)?new RegExp("\\b"+word+"\\b").test(text):text.includes(word);
}

type Sample={title:string;body:string};
export function trainTopics(history:Sample[]){
  const recent=history.slice(0,200).map(item=>({
    name:series(item.title),title:normalize(item.title),tags:splitCaption(item.body).topics,
  }));
  return (title:string,body="")=>{
    const head=normalize(title),detail=normalize(splitCaption(body).body);
    if(!head&&!detail)return [];
    const scores=new Map<string,number>();
    function add(tag:string,score:number){
      scores.set(tag,Math.max(score,scores.get(tag)??0));
    }
    const titleAI=/\bai\b|人工智能|大模型|aigc/.test(head)||tools.some(t=>matches(head,normalize(t)));
    for(const [text,base] of [[head,100],[detail,60]] as const){
      if(!text)continue;
      for(const {words,tags} of phrases){
        const length=Math.max(0,...words.filter(w=>matches(text,w)).map(w=>w.length));
        if(length)tags.forEach((tag,i)=>add(tag,base+length-i*35));
      }
      for(const literal of text.match(/雅思|托福|\d\+\d|(?:19|20)\d{2}高考/g)??[])add(literal,base+10);
      const named=tools.filter(t=>matches(text,normalize(t)));
      named.forEach(t=>add(t,base+15));
      const ai=named.length>0||/\bai\b|人工智能|大模型|aigc/.test(text);
      if(ai)add("人工智能",base-50);
      for(const [pattern,combined,subject] of actions){
        if(!pattern.test(text))continue;
        add(subject,base+12);
        if(ai||titleAI)add(combined,base+25);
      }
    }
    // A single shared word never authorizes importing all tags from another plan.
    const name=series(head);
    for(const row of recent){
      for(const tag of row.tags){
        const key=normalize(tag);
        if(key.length>=2&&/\p{Script=Han}/u.test(key)&&head.includes(key))add(tag,85);
      }
      if(name.length>=4&&name!==head&&head!==row.title&&name===row.name&&row.tags.length&&!scores.size)add(row.tags[0],30);
    }
    return uniqueTopics([...scores.keys()].sort((a,b)=>scores.get(b)!-scores.get(a)!)).slice(0,4);
  };
}
