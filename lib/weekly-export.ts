import {crc32,deflateRawSync} from "node:zlib";
import {accounts,slotLabel} from "./accounts.ts";
import {progress,type Week} from "./week-model.ts";

// Minimal OOXML package for the offline Windows app. No Office installation or remote service required.
function zip(parts:Record<string,string>){
  const files:Buffer[]=[],directory:Buffer[]=[];
  let offset=0;
  for(const [name,content] of Object.entries(parts)){
    const path=Buffer.from(name),source=Buffer.from(content),packed=deflateRawSync(source);
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(8,8);
    header.writeUInt16LE(33,12);header.writeUInt32LE(crc32(source),14);
    header.writeUInt32LE(packed.length,18);header.writeUInt32LE(source.length,22);header.writeUInt16LE(path.length,26);
    const entry=Buffer.alloc(46);entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);
    header.copy(entry,6,4);entry.writeUInt32LE(offset,42);
    files.push(header,path,packed);directory.push(entry,path);
    offset+=header.length+path.length+packed.length;
  }
  const index=Buffer.concat(directory),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(directory.length/2,8);end.writeUInt16LE(directory.length/2,10);
  end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,index,end]);
}
const main="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg="http://schemas.openxmlformats.org/package/2006/relationships";
const type="application/vnd.openxmlformats-officedocument.spreadsheetml.";
const xml=(s:string)=>Array.from(s).filter(c=>c==="\n"||c==="\t"||c.charCodeAt(0)>=32).join("").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const col=(i:number)=>String.fromCharCode(65+i);
type Cell=string|number|null|{formula:string;value:number};
function cell(v:Cell,address:string,style:number){
  const c='<c r="'+address+'" s="'+style+'"';
  if(v==null)return c+'/>';
  if(typeof v==="number")return c+'><v>'+v+'</v></c>';
  if(typeof v==="object")return c+'><f>'+xml(v.formula)+'</f><v>'+v.value+'</v></c>';
  // User text, including values beginning with =, is always an inline string.
  return c+' t="inlineStr"><is><t xml:space="preserve">'+xml(v.slice(0,32767))+'</t></is></c>';
}
const fills=["122A46","265278","F1F6FA","FFF1D4","DCF6ED","E0EBF6","FFFFFF"];
const fonts=[["192D47",11,0],["FFFFFF",16,1],["FFFFFF",11,1],["8F4804",11,1],["00654F",11,1],["123256",11,1]];
const formats=[[0,8],[1,2],[2,3],[0,4],[3,5],[4,6],[5,7],[0,8]];
const styles='<styleSheet xmlns="'+main+'"><fonts count="6">'+fonts.map(([color,size,bold])=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Microsoft YaHei"/></font>').join("")+
  '</fonts><fills count="9"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
  fills.map(c=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+c+'"/><bgColor indexed="64"/></patternFill></fill>').join("")+
  '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">'+
  formats.map(([font,fill],i)=>'<xf numFmtId="0" fontId="'+font+'" fillId="'+fill+'" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center" horizontal="'+(i===7?"left":"center")+'" wrapText="1"/></xf>').join("")+
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function sheet(widths:number[],rows:Cell[][],summary=false){
  const end=col(widths.length-1),merges=[ "A1:"+end+"1" ];
  if(summary)merges.push("A3:A"+(rows.length-1));
  const body=rows.map((row,r)=>{
    const total=summary&&r===rows.length-1;
    const cells=row.map((v,i)=>{
      let style=r===0?1:r===1?2:total?6:r%2?3:0;
      if(r>1&&!total){
        if(v==="待确认"||summary&&(i===7||i===8)&&Number(v)>0)style=4;
        if(v==="已加微信"||summary&&i===9&&typeof v==="object"&&v&&v.value>0)style=5;
        if(i===10||!summary&&i===7)style=7;
      }
      return cell(v,col(i)+(r+1),style);
    }).join("");
    const height=r===0?38:r===1?32:Math.min(400,Math.max(36,...row.map((v,i)=>typeof v==="string"?v.split("\n").reduce((n,s)=>n+Math.max(1,Math.ceil(s.length*2.2/widths[i])),0)*17+7:0)));
    return '<row r="'+(r+1)+'" ht="'+height+'" customHeight="1">'+cells+'</row>';
  }).join("");
  return '<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
    widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+
    '</cols><sheetData>'+body+'</sheetData><mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join("")+
    '</mergeCells><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/></worksheet>';
}
export function exportWeek(week:Week){
  const draft=week.rows.some(r=>!r.verified);
  const period=week.from+" 至 "+week.to;
  const title="数据统计　"+period+(draft?"　草稿 · 待核对":"");
  const summary:Cell[][]=[[title],["统计周期","账号","平台","视频发布数量","视频播放量","视频点赞量","新增关注人数","私信","评论","转化","备注"]];
  const leads:Cell[][]=[["线索确认　"+period],["统计周期","老师","账号","账号位","来源","昵称或代号","微信状态","备注"]];
  const works:Cell[][]=[["单篇数据播放量　"+period],["账号","平台","视频发布时间","视频标题","累计播放量","累计点赞","累计评论","累计收藏","累计分享","数据时间（北京时间）"]];
  for(const row of week.rows){
    const a=accounts.find(a=>a.id===row.slot)!,d=row.data;
    const name=d.name||a.name+" · "+slotLabel(a),platform=a.platform==="视频号"?"微信视频号":a.platform;
    for(const l of d.leads)leads.push([period,a.name,name,slotLabel(a),l.source,l.alias,l.status,l.note]);
    for(const w of row.capture?.works.length?row.capture.works:row.works)works.push([name,platform,w.date+" "+(w.time??""),w.title,w.views,w.likes??null,w.comments??null,w.saves??null,w.shares??null,w.collected?new Date(w.collected).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}):""]);
  }
  const last=Math.max(3,leads.length);
  for(const [i,row] of week.rows.entries()){
    const a=accounts.find(a=>a.id===row.slot)!,d=row.data;
    const name=d.name||a.name+" · "+slotLabel(a),platform=a.platform==="视频号"?"微信视频号":a.platform;
    const {added,waiting}=progress(d);
    const note=[!row.verified?("待核对"+(waiting?" · "+waiting+" 条待确认":"")):"",d.note,
      ...d.leads.filter(l=>l.status==="已加微信").map(l=>[l.alias,l.note].filter(Boolean).join(" · "))].filter(Boolean).join("\n");
    const formula='COUNTIFS(线索确认!$B$3:$B$'+last+',"'+a.name+'",线索确认!$D$3:$D$'+last+',"'+slotLabel(a)+'",线索确认!$G$3:$G$'+last+',"已加微信")';
    summary.push([i?null:period,name,platform,d.posts,d.views,d.likes,d.fans,d.messages,d.comments,
      !row.verified&&!added?null:{formula,value:added},note]);
  }
  const total:Cell[]=[draft?"已填合计":"合计",null,null];
  for(let i=3;i<=9;i++){
    const values=summary.slice(2).map(r=>r[i]).filter(v=>v!=null);
    const value=values.reduce<number>((sum,v)=>sum+(typeof v==="number"?v:typeof v==="object"?v.value:0),0);
    total.push(values.length?{formula:"SUM("+col(i)+"3:"+col(i)+summary.length+")",value}:null);
  }
  summary.push(total);
  const names=[week.to.slice(0,4)+"年"+Number(week.to.slice(5,7))+"月份统计","单篇数据播放量","线索确认"];
  const files:Record<string,string>={
    "[Content_Types].xml":'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+type+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+type+'styles+xml"/>'+names.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+type+'worksheet+xml"/>').join("")+'</Types>',
    "_rels/.rels":'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><bookViews><workbookView activeTab="0"/></bookViews><sheets>'+names.map((name,i)=>'<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>',
    "xl/_rels/workbook.xml.rels":'<Relationships xmlns="'+pkg+'">'+names.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'<Relationship Id="rId4" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    "xl/styles.xml":styles,
    "xl/worksheets/sheet1.xml":sheet([17,25,15,16,15,15,17,10,10,10,46],summary,true),
    "xl/worksheets/sheet2.xml":sheet([26,16,24,58,16,14,14,14,14,24],works),
    "xl/worksheets/sheet3.xml":sheet([24,13,24,18,17,22,15,55],leads)
  };
  const date=week.monday.split("-").map(Number);
  return {name:"数据统计"+(week.custom?week.from+"至"+week.to:date[0]+"年"+date[1]+"月"+date[2]+"日")+(draft?"-草稿":"")+".xlsx",bytes:zip(files)};
}
