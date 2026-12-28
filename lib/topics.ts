export function uniqueTopics(values:string[]){
  const seen=new Set<string>();
  return values.filter(value=>{
    const key=value.normalize("NFKC").toLowerCase();
    if(!key||seen.has(key))return false;
    seen.add(key);
    return true;
  });
}

export function parseTopics(text:string){
  return uniqueTopics(text.split(/[\s#＃,，、;；]+/u));
}

// Retain the on-disk format used by existing plans, inbox .txt files and copy/paste.
export function splitCaption(text:string){
  const lines=text.trim().split(/\r?\n/);
  let end=lines.length;
  while(end>0&&/^(?:[#＃][^\s#＃]+\s*)+$/u.test(lines[end-1].trim()))end--;
  return {body:lines.slice(0,end).join("\n").trim(),topics:parseTopics(lines.slice(end).join(" "))};
}

export function joinCaption(body:string,topics:string[]){
  const saved=splitCaption(body);
  const tags=uniqueTopics([...saved.topics,...topics]).map(t=>"#"+t).join(" ");
  return [saved.body,tags].filter(Boolean).join("\n");
}
