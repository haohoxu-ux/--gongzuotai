import type {Page,Locator} from "playwright-core";

import {platforms,type Platform} from "./publish-platforms.ts";

const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

// Only picker items outside the editor are eligible. Never click an arbitrary
// text match or assume a click created a native topic.
export async function hasTopic(editor:Locator,platform:Platform,name:string){
  const selector=platforms[platform].entities+', [data-type=topic], [contenteditable=false][data-id], a[href*="topic"], a[href*="hashtag"]';
  return editor.evaluate((el,{selector,name})=>Array.from(el.querySelectorAll(selector)).some(node=>{
    const text=node.textContent?.replace(/\u200b/g,"").trim();
    return text===name||text===name.slice(1)||text===name+"[话题]#";
  }),{selector,name},{timeout:1800});
}

export async function fillTopics(page:Page,editor:Locator,topics:string[],guard:()=>void,platform:Platform){
  const missing:string[]=[];
  const native=(name:string)=>hasTopic(editor,platform,name);
  // Channels tokenizes space-separated hashtags itself inside the embedded editor.
  if(platform==="视频号"&&await editor.evaluate(el=>el.matches(".post-desc-box .input-editor"))){
    guard();
    await editor.click({timeout:2500});
    await editor.press("Control+End",{timeout:2000});
    const prefix=await editor.evaluate(el=>{
      const doc=el.ownerDocument;
      if(!el.matches(":focus")||!el.contains(doc.getSelection()?.focusNode??null))return null;
      return el.textContent?.replace(/\u200b/g,"").trim()?" ":"";
    });
    if(prefix===null)throw Error("视频描述框失去焦点，请核对话题。");
    guard();
    await page.keyboard.insertText(prefix+topics.map(topic=>"#"+topic).join(" ")+" ");
    await editor.blur({timeout:1500});
    const deadline=Date.now()+4000;
    do{
      guard();
      const tags=await editor.locator('[data-type="topic"]').allTextContents();
      const selected=new Set(tags.map(tag=>tag.replace(/\u200b/g,"").trim()));
      const absent=topics.map(topic=>"#"+topic).filter(tag=>!selected.has(tag));
      if(!absent.length||Date.now()>=deadline)return absent;
      await pause(150);
    }while(true);
  }
  async function end(){
    guard();
    await editor.press("Control+End",{timeout:2000});
    guard();
    if(!await editor.evaluate(el=>el===document.activeElement&&el.contains(document.getSelection()?.focusNode??null)))
      throw Error("正文编辑框失去焦点，已停止填写话题。");
  }
  await end();
  if((await editor.textContent())?.replace(/\u200b/g,"").trim())await editor.press("Enter");
  for(const [index,topic] of topics.entries()){
    const name="#"+topic;
    if(await native(name))continue;
    await end();
    // Rich-text widgets can leave the caret before a tag after selection.
    if(index>0){
      const insideTag=await editor.evaluate((el,selector)=>{
        const focus=document.getSelection()?.focusNode;
        const element=focus instanceof Element?focus:focus?.parentElement;
        const tag=element?.closest(selector);
        return !!tag&&el.contains(tag);
      },platforms[platform].entities+",[data-type=topic],a");
      if(insideTag){
        missing.push(...topics.slice(index).map(value=>"#"+value));
        break;
      }
      await editor.press("Space");
    }
    guard();
    await editor.press("#");
    guard();
    if(!await editor.evaluate(el=>el===document.activeElement))throw Error("话题编辑框已变化。");
    await page.keyboard.insertText(topic);
    const deadline=Date.now()+6000;
    while(Date.now()<deadline){
      guard();
      const items=page.locator(platforms[platform].options+',[role="option"]').filter({visible:true});
      const index=await items.evaluateAll((nodes,tag)=>{
        const exact=nodes.map((node,i)=>{
          if(node.closest('button,a,input,[role=button],[aria-disabled=true],[contenteditable=true]'))return -1;
          const first=(node as HTMLElement).innerText.trim().split(/\n/)[0].trim();
          return first===tag||first===tag.slice(1)?i:-1;
        }).filter(i=>i>=0);
        return exact.length===1?exact[0]:-1;
      },name);
      if(index>=0){
        const item=await items.nth(index).elementHandle({timeout:700}).catch(()=>null);
        if(!item)continue;
        guard();
        try{
          const valid=await item.evaluate((node,tag)=>!node.closest('button,a,input,[role=button],[aria-disabled=true],[contenteditable=true]')&&
            [tag,tag.slice(1)].includes((node as HTMLElement).innerText.trim().split(/\n/)[0].trim()),name).catch(()=>false);
          if(!valid)continue;
          guard();
          await item.click({timeout:1400}).catch(()=>{});
        }finally{await item.dispose().catch(()=>{})}
        break;
      }
      await pause(180);
    }
    for(let i=0;i<20&&!await native(name);i++)await pause(120);
    if(!await native(name)){
      missing.push(name);
      guard();
      if(await editor.evaluate(el=>el===document.activeElement))await editor.press("Escape");
    }
  }
  if(await editor.evaluate(el=>el===document.activeElement))await editor.blur({timeout:1500});
  for(const topic of topics){
    const name="#"+topic;
    if(!missing.includes(name)&&!await native(name))missing.push(name);
  }
  return missing;
}
