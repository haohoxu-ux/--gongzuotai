import {splitCaption,uniqueTopics} from "./topics.ts";

// Multi-label nearest neighbours. Each example pairs title vocabulary with editorial tags.
const examples=[
  ["马来西亚留学 马来西亚本科 大马留学 马来亚大学 马来西亚大学 马来西亚申请","马来西亚留学 本科申请 留学规划"],
  ["马诺 诺丁汉大学马来西亚分校","马诺 马来西亚留学 诺丁汉大学"],
  ["国际本科 国际项目 2+2 3+1 1+3 4+0 3+0 海外本科","国际本科 升学规划 择校指南"],
  ["中外合作办学 中外合办 合作办学 双学位","中外合作办学 国际本科 升学规划"],
  ["留学申请 留学规划 出国留学 留学中介 留学选校 留学避坑","留学申请 留学规划 选校攻略"],
  ["留学费用 留学预算 学费 生活费 一年花费 奖学金","留学费用 留学预算"],
  ["本科申请 申请材料 申请截止 申请条件 申请流程 入学要求 报名时间","本科申请 申请攻略"],
  ["高考 高考分数 高考成绩 高考后 高考生 高考志愿 本科线 低分升学","高考 升学规划 高考生"],
  ["志愿填报 填志愿 报志愿 平行志愿 高考志愿 冲稳保 滑档 退档 分数线","志愿填报 高考志愿 择校指南"],
  ["如何选专业 专业选择 热门专业 大学专业 就业前景 冷门专业 转专业","专业选择 就业方向 升学规划"],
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
];

function features(text:string){
  const terms=new Set<string>();
  for(const word of text.normalize("NFKC").toLowerCase().replace(/怎么|如何|为什么|选择/g," ").match(/[\p{Script=Han}]+|[a-z]+|\d\+\d/gu)??[]){
    if(/^[a-z0-9]/.test(word)){terms.add(word);continue}
    for(let n=2;n<=4;n++)for(let i=0;i<=word.length-n;i++)terms.add(word.slice(i,i+n));
  }
  return terms;
}

type Sample={title:string;body:string};
export function trainTopics(history:Sample[]){
  const rows=examples.flatMap(([titles,tags])=>titles.split(" ").map(title=>({terms:features(title),tags:tags.split(" "),boost:1})));
  for(const item of history.slice(0,200)){
    const {topics}=splitCaption(item.body);
    if(topics.length)rows.push({terms:features(item.title),tags:topics,boost:1.4});
  }
  const frequency=new Map<string,number>();
  for(const row of rows)for(const term of row.terms)frequency.set(term,(frequency.get(term)??0)+1);
  const weight=(term:string)=>Math.log((1+rows.length)/(frequency.get(term)??1));
  const norm=(terms:Set<string>)=>Math.sqrt([...terms].reduce((n,t)=>n+weight(t)**2,0));
  const index=rows.map(row=>({...row,norm:norm(row.terms)}));
  return (title:string)=>{
    const query=features(title),length=norm(query);
    if(!length)return [];
    const scores=new Map<string,{score:number;tags:string[]}>();
    for(const row of index){
      let dot=0;
      for(const t of query)if(row.terms.has(t))dot+=weight(t)**2;
      const score=row.norm?row.boost*dot/(length*row.norm):0;
      const key=row.tags.join(" ");
      if(score>(scores.get(key)?.score??0))scores.set(key,{score,tags:row.tags});
    }
    const neighbors=[...scores.values()].sort((a,b)=>b.score-a.score).slice(0,3);
    const votes=new Map<string,number>();
    for(const {score,tags} of neighbors){
      if(score<neighbors[0].score*.45)continue;
      tags.forEach((tag,i)=>votes.set(tag,(votes.get(tag)??0)+score/(1+i*.6)));
    }
    const ranked=[...votes].sort((a,b)=>b[1]-a[1]).map(([tag])=>tag);
    const literal:string[]=title.match(/雅思|托福|\d[+＋]\d|(?:19|20)\d{2}高考/g)??[];
    if(!ranked.length&&!literal.length){
      const words=new Intl.Segmenter("zh",{granularity:"word"}).segment(title);
      for(const {segment,isWordLike} of words){
        if(isWordLike&&segment.length>=2&&!/^(怎么|如何|可以|为什么|什么|需要|知道|一个|哪些|到底|还是|真的|\d+)$/.test(segment))literal.push(segment);
      }
    }
    return uniqueTopics([...literal,...ranked]).slice(0,4);
  };
}
