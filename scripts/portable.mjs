import {buildStudio} from "./studio-build.mjs";
import {readdirSync,readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync} from "node:fs";
import {join,dirname,resolve} from "node:path";
import {execFileSync} from "node:child_process";

const base=resolve(".next","standalone");
const stage=process.argv[2];
if(!/^orbit-[0-9]+$/.test(stage))throw Error("Provide unique orbit-<timestamp> directory");
const out=resolve(".local","release",stage);
mkdirSync(out);
const dest=join(out,"app");
const exe="学识教育·星舰驾驶舱.exe";
const license=resolve(".local","release","node-LICENSE.txt");
if(!existsSync(license)||!readFileSync(license,"utf8").startsWith("Node.js is licensed"))throw Error("Missing Node.js LICENSE");
const root=process.cwd();
const denyFile=resolve(".local","package-exclusions.json");
const exclusions=existsSync(denyFile)?JSON.parse(readFileSync(denyFile,"utf8")):[];
if(!Array.isArray(exclusions)||exclusions.some(x=>typeof x!=="string"||!x))throw Error("请检查本机打包排除名单");
const escaped=JSON.stringify(root).slice(1,-1);
function file(src,target){
  if(/(\.sqlite|\.env|\.clip|[\\/]workbench\.json|[\\/]\.local[\\/]|\.(?:mp4|webm|mov|db|csv)$)/i.test(target.slice(out.length)))throw Error(target);
  mkdirSync(dirname(target),{recursive:true});
  if(/\.(js|json|html|css|txt|mjs|rsc)$/i.test(src)){
    const content=readFileSync(src,"utf8").replaceAll(escaped,".").replaceAll(root.replaceAll("\\","/"),".");
    if(content.includes(root)||exclusions.some(value=>content.includes(value))) throw Error("打包时发现本机私有信息 "+src);
    writeFileSync(target,content);
  }else copyFileSync(src,target);
}
function copy(src,target){
  for(const ent of readdirSync(src,{withFileTypes:true})){
    if(ent.isSymbolicLink()||ent.name.endsWith(".map")||ent.name.endsWith(".nft.json"))continue;
    const from=join(src,ent.name),to=join(target,ent.name);
    if(ent.isDirectory())copy(from,to);
    else if(ent.isFile())file(from,to);
  }
}
for(const name of ["package.json","server.js"])file(join(base,name),join(dest,name));
copy(join(base,".next"),join(dest,".next"));
copy(resolve(".next","static"),join(dest,".next","static"));
copy(resolve("public"),join(dest,"public"));
const modules=join(base,"node_modules",".pnpm");
for(const sub of readdirSync(modules)){
  if(sub==="node_modules"||sub==="semver@6.3.2")continue;
  const pkg=join(modules,sub,"node_modules");
  if(!existsSync(pkg))continue;
  copy(pkg,join(dest,"node_modules"));
  const original=join(root,"node_modules",".pnpm",sub,"node_modules");
  const name=sub.slice(0,sub.indexOf("@",1)).replace("+","/");
  if(existsSync(join(original,name))){
    for(const doc of readdirSync(join(original,name)).filter(f=>/^(licen[cs]e|notice|copying)(\..*)?$/i.test(f))){
      file(join(original,name,doc),join(dest,"node_modules",name,doc));
    }
  }
}
copy(resolve("node_modules","playwright-core"),join(dest,"node_modules","playwright-core"));
buildStudio(dest);
file(process.execPath,join(dest,"node.exe"));
file(license,join(dest,"node-LICENSE.txt"));
const icon=join(out,"ship.ico");
const {createRequire}=await import("node:module");
const sharp=createRequire(import.meta.resolve("next"))("sharp");
const png=await sharp("app/icon.svg",{density:420}).resize(128,128).png().toBuffer();
const header=Buffer.from("00000100010080800000010020000000000016000000","hex");
header.writeUInt32LE(png.length,14);
writeFileSync(icon,Buffer.concat([header,png]));
execFileSync(join(process.env.SystemRoot,"Microsoft.NET","Framework64","v4.0.30319","csc.exe"),
  ["/nologo","/target:winexe","/win32icon:"+icon,"/codepage:65001","/r:System.Windows.Forms.dll","/r:System.Drawing.dll","/out:"+join(out,exe),resolve("scripts/Launcher.cs")],{stdio:"inherit"});
file("scripts/使用说明.txt",join(out,"使用说明.txt"));
console.log(out);
