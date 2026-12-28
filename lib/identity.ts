import type {Account} from "./accounts.ts";

export function validHandle(platform:Account["platform"],value:string){
  const pattern=platform==="视频号"?/^[\w.@-]{1,80}$/:/^[\w.-]{1,64}$/;
  return pattern.test(value)&&/[a-zA-Z0-9]/.test(value);
}
export function requireHandle(platform:Account["platform"],value:string){
  if(!validHandle(platform,value))throw Error("请填写创作者首页显示的"+(platform==="视频号"?"视频号 ID":platform+"号")+"，不支持昵称、空格或主页链接。");
}
