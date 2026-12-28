// Minimal box tree for container checks. The actual upload test uses the user clip.
function box(kind:string,bytes:Buffer){
  const head=Buffer.alloc(8);
  head.writeUInt32BE(8+bytes.length);
  head.write(kind,4);
  return Buffer.concat([head,bytes]);
}
export function movie(content:string){
  const handler=box("hdlr",Buffer.concat([Buffer.alloc(8),Buffer.from("vide")]));
  return Buffer.concat([box("ftyp",Buffer.from("isom0000")),box("moov",box("trak",box("mdia",handler))),box("mdat",Buffer.from(content))]);
}
