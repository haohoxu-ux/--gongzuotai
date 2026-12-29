import type {Page} from "playwright-core";
import type {Account} from "./accounts.ts";

export type Platform = Account["platform"];

export const platforms = {
  抖音: {
    schedule: '[class*="schedule-part"],[class*="schedulePart"]',
    options: '[class*=tag-hash-view-name-],[class*=mention] .item,[class*=topic] [class*=item],[class*=hash] [class*=item]',
    entities: '[data-mention="#"],[data-topic-id],[data-hashtag-id],.mention[data-id],[data-type=hashtag]',
    replace: '[class*=preview-button-]',
    ready: '[class*=upload] [data-status="success"],[class*=video] [class*=upload-success]',
    busy: '.semi-spin-spinning,.semi-progress-circle:not([aria-valuenow="100"])',
  },
  小红书: {
    schedule: ".post-time-wrapper",
    options: '.item,.suggestion-item',
    entities: 'a.tiptap-topic[data-topic],[data-topic-id],.topic[data-id],[data-type=mention]',
    replace: '.video-plugin-title .video-plugin-title-action',
    ready: '.upload-content [data-status="success"],.video-upload-success',
    busy: '.d-loading,.el-loading-mask',
  },
  视频号: {
    schedule: ".post-time-wrap",
    options: '.weui-desktop-dropdown__list-ele,[class*=topic] [class*=item]',
    entities: '[data-topic-id],[data-type=tag],.topic-tag',
    replace: '.video-upload-wrap,.video-wrap',
    ready: '.post-media-preview-wrap:has(video:visible):has(.media-opr:visible),.video-upload-wrap [data-status="success"],.video-upload-success',
    busy: '.post-media-preview-wrap .upload-progress,.weui-desktop-loading,.weui-desktop-loading__wrp',
  },
} satisfies Record<Platform,Record<string,string>>;

export function busySelector(platform:Platform){
  return '[aria-busy=true],[role=progressbar]:not([aria-valuenow="100"]),.spinner,[class*=spinner i],.loading,.loading-spinner,[class*=loading-mask],[role=status][aria-label*=加载],'+platforms[platform].busy;
}

export async function videoState(page:Page,platform:Platform){
  const visible=async(selector:string)=>await page.locator(selector).filter({visible:true}).count()>0;
  const message=async(pattern:RegExp)=>await page.getByText(pattern).filter({visible:true}).count()>0;
  if(await message(/^(?:视频)?(?:上传失败|处理失败|转码失败)/))throw Error("视频处理失败");
  if(await message(/^(?:视频)?(?:正在上传|上传中|取消上传|上传过程中|正在转码|转码中|处理中|正在处理视频)/)
    ||await visible(busySelector(platform)))return false;
  const incomplete=await page.locator("progress:visible").evaluateAll(nodes=>nodes.some(node=>{
    const bar=node as HTMLProgressElement;
    return !bar.hasAttribute("value")||bar.value<bar.max;
  }));
  if(incomplete)return false;
  // Both editors keep a replacement action after the success toast disappears.
  const replacement=page.locator(platforms[platform].replace).filter({visible:true,hasText:/重新上传|替换视频|更换视频/});
  if(await replacement.count()===1)return true;
  return await message(/^(?:视频)?(?:上传成功|上传完成|处理完成|转码完成)$/)
    ||await visible(platforms[platform].ready);
}

export async function waitForVideo(page:Page,platform:Platform,guard:()=>void){
  const deadline=Date.now()+240000;
  let stableSince=0;
  while(Date.now()<deadline){
    guard();
    if(await videoState(page,platform)){
      stableSince ||= Date.now();
      if(Date.now()-stableSince>=1600)return;
    }else stableSince=0;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error("视频上传或转码未确认，请在平台核对");
}
