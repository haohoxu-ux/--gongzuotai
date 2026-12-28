import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {open,type FileHandle} from "node:fs/promises";

function invalid():never{
  throw Error("视频已损坏、格式不符或缺少视频轨道，请重新导出 MP4、MOV 或 WebM。");
}

// Walk box boundaries without loading media payloads into memory.
async function inspectMovie(file:FileHandle,size:number){
  let video=false,payload=false,count=0;
  async function boxes(start:number,end:number,depth:number){
    for(let pos=start;pos<end;){
      if(++count>30000||end-pos<8)invalid();
      const head=Buffer.alloc(32);
      const {bytesRead}=await file.read(head,0,32,pos);
      const short=head.readUInt32BE(0),kind=head.toString("latin1",4,8);
      const header=short===1?16:8;
      const length=short===1?Number(head.readBigUInt64BE(8)):short||end-pos;
      if(bytesRead<header||length<header||length>end-pos)invalid();
      if(depth===0&&kind==="mdat"&&length>header)payload=true;
      if(depth===3&&kind==="hdlr"&&length>=header+12&&head.toString("latin1",header+8,header+12)==="vide")video=true;
      if(kind===["moov","trak","mdia"][depth])await boxes(pos+header,pos+length,depth+1);
      pos+=length;
    }
  }
  await boxes(0,size,0);
  if(!payload||!video)invalid();
}

async function inspectWebm(file:FileHandle,size:number){
  const bytes=Buffer.alloc(Math.min(size,4*1024*1024));
  const read=await file.read(bytes,0,bytes.length,0);
  const head=bytes.subarray(0,read.bytesRead);
  if(head.readUInt32BE(0)!==0x1a45dfa3||!head.subarray(0,256).includes("webm"))invalid();
  // EBML variable-width sizes, with open-ended Segment/Cluster for streaming.
  let video=false,block=false,count=0;
  function elements(start:number,end:number,parent:number){
    for(let pos=start;pos<end;){
      if(++count>50000||pos>=head.length)invalid();
      const width= Math.clz32(head[pos])-23;
      if(width>4||pos+width>=head.length)invalid();
      const id=head.readUIntBE(pos,width);
      pos+=width;
      const n=Math.clz32(head[pos])-23;
      if(n>8||pos+n>head.length)invalid();
      let length=head[pos++]&(255>>n),unknown=length===(255>>n);
      for(let i=1;i<n;i++){unknown=unknown&&head[pos]===255;length=length*256+head[pos++]}
      const next=unknown&&(id===0x18538067||id===0x1f43b675)?end:pos+length;
      if(next>end||!Number.isSafeInteger(next))invalid();
      if(parent===0xae&&id===0x83&&length===1&&head[pos]===1)video=true;
      if((parent===0x1f43b675&&id===0xa3||parent===0xa0&&id===0xa1)&&length>4)block=true;
      if((parent===0&&id===0x18538067)||(parent===0x18538067&&(id===0x1654ae6b||id===0x1f43b675))||
         (parent===0x1654ae6b&&id===0xae)||(parent===0x1f43b675&&id===0xa0))elements(pos,next,id);
      if(video&&block)return;
      pos=next;
    }
  }
  elements(0,size,0);
  if(!video||!block)invalid();
}

export async function validateVideo(path:string,name:string){
  const file=await open(/* turbopackIgnore: true */ path,"r").catch(()=>{throw Error("无法读取视频，请重新选择文件。")});
  try{
    const {size}=await file.stat();
    if(size>2*1024**3)throw Error("单条视频不能超过 2 GB。");
    if(size<12)invalid();
    if(/\.webm$/i.test(name))await inspectWebm(file,size);
    else if(/\.(mp4|mov)$/i.test(name))await inspectMovie(file,size);
    else invalid();
  }finally{await file.close()}
}

export async function fingerprint(path:string){
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(/* turbopackIgnore: true */ path))hash.update(chunk);
  return hash.digest("hex");
}
