import type {Page,Locator} from "playwright-core";

const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

// Only picker items outside the editor are eligible. Never click an arbitrary
// text match or assume a click created a native topic.
export async function fillRedTopics(page:Page,editor:Locator,topics:string[],guard:()=>void){
  const missing:string[]=[];
  async function native(name:string){
    guard();
    return editor.evaluate((el,tag)=>{
      const text=(el.textContent||"").replace(/\u200b/g,"");
      return text.includes(tag+"[话题]#")||Array.from(el.querySelectorAll('[contenteditable=false],[data-type=topic],a')).some(n=>n.textContent?.trim()===tag);
    },name,{timeout:1800});
  }
  async function end(){
    guard();
    await editor.press("Control+End",{timeout:2000});
    guard();
    if(!await editor.evaluate(el=>el===document.activeElement&&el.contains(document.getSelection()?.focusNode??null)))
      throw Error("正文编辑框失去焦点，已停止填写话题。");
  }
  await end();
  await editor.press("Enter");
  for(const [index,topic] of topics.entries()){
    const name="#"+topic;
    if(await native(name))continue;
    await end();
    // Rich-text widgets can leave the caret before a tag after selection.
    if(index>0)await editor.press("Space");
    guard();
    await editor.press("#");
    guard();
    if(!await editor.evaluate(el=>el===document.activeElement))throw Error("话题编辑框已变化。");
    await page.keyboard.insertText(topic);
    const deadline=Date.now()+6000;
    while(Date.now()<deadline){
      guard();
      const items=page.locator('.item:visible,[role="option"]:visible');
      const index=await items.evaluateAll((nodes,tag)=>{
        const exact=nodes.map((node,i)=>{
          if(node.closest('form button,a,input,button[type=submit],[contenteditable=true]'))return -1;
          const first=(node as HTMLElement).innerText.trim().split(/\n/)[0].trim();
          return first===tag?i:-1;
        }).filter(i=>i>=0);
        return exact.length===1?exact[0]:-1;
      },name);
      if(index>=0){
        const item=await items.nth(index).elementHandle({timeout:700}).catch(()=>null);
        if(!item)continue;
        guard();
        try{
          const valid=await item.evaluate((node,tag)=>!node.closest('form button,a,input,button[type=submit],[contenteditable=true]')&&
            (node as HTMLElement).innerText.trim().split(/\n/)[0].trim()===tag,name).catch(()=>false);
          if(!valid)continue;
          guard();
          await item.click({timeout:1400}).catch(()=>{});
        }finally{await item.dispose().catch(()=>{})}
        break;
      }
      await pause(180);
    }
    for(let i=0;i<8&&!await native(name);i++)await pause(120);
    if(!await native(name)){
      missing.push(name);
      guard();
      if(await editor.evaluate(el=>el===document.activeElement))await editor.press("Escape");
    }
  }
  for(const topic of topics){
    const name="#"+topic;
    if(!missing.includes(name)&&!await native(name))missing.push(name);
  }
  return missing;
}
