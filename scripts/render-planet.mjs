// Generate the cockpit's icy world and a sparse star field offline. No remote assets.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");
let seed = 73;
function random() {
  seed = Math.imul(1664525,seed)+101390422 >>> 0;
  return seed / 4294967296;
}
const table = Float32Array.from({length:1<<20},()=>random()*2-1);
const sample = n=>table[n&1048575];
const fade = v=>v*v*(3-2*v);
const mix = (a,b,t)=>a+(b-a)*t;
const clamp = n=>Math.max(0,Math.min(1,n));
function noise(x,y,z) {
  const X=Math.floor(x), Y=Math.floor(y), Z=Math.floor(z);
  const p=X+Y*521+Z*32713;
  const a=fade(x-X),b=fade(y-Y),c=fade(z-Z);
  return mix(mix(mix(sample(p),sample(p+1),a),mix(sample(p+521),sample(p+522),a),b),
    mix(mix(sample(p+32713),sample(p+32714),a),mix(sample(p+33234),sample(p+33235),a),b),c);
}
function fbm(x,y,z,n=7,d=.56) {
  let v=0,amp=.56;
  for(let i=0;i<n;i++){
    v+=amp*noise(x,y,z);
    const t=x;
    x=(1.6*x+1.23*y)+18;
    y=(-1.23*t+1.6*y)+31;
    z=z*2.02+9;
    amp*=d;
  }
  return v;
}
const width=1024;
const rgba = Buffer.alloc(width*width*4);
for(let j=0;j<width;j++)for(let i=0;i<width;i++){
  const x=(i+.5)*2/width-1, y=(j+.5)*2/width-1,r=x*x+y*y;
  if(r>=1)continue;
  const z=Math.sqrt(1-r),l=-.568*x-.766*y-.318*z;
  const m=fbm(x*3+10,y*3,z*3,5);
  const u=x+.37*m,v=y+.21*fbm(x*4,y*4,z*4,6);
  const f=fbm(u*4,v*6+9,z*5,9,.65);
  const land=clamp((f+.07)*13),snow=clamp((f-.04)*2.4);
  const e=fbm(x*12,y*12,z*12,7,.68);
  const cloud=clamp((fbm((x+.21*m)*8,(y+.15*f)*16,z*10,8,.62)+.4*e-.08)*1.85);
  const rough=clamp(.4+e*.6+noise(224*x,224*y,224*z)*.32);
  const diffuse=Math.pow(clamp(l+.12),1.25);
  const glint=Math.pow(clamp((-x*.51-y*.73+z*.45)),24);
  const spec=glint*(1-land)*.47;
  const light=(.16+land*(.21+.57*rough)+snow*.39+cloud*.78)*diffuse+spec;
  const edge=Math.pow(1-z,2.8);
  const haze=Math.pow(1-z,1.45)*(.16+clamp(l+.14)*.93);
  const rim=Math.pow(1-z,14)*(.32+clamp(l+.1));
  const night=(1-clamp(l*5+.65));
  const city=(land*clamp(1-Math.abs(f+.015)*7))*night*clamp((noise(x*310,y*310,z*310)-.46)*6)*clamp((noise(x*15,y*15,z*15)+.24)*3);
  const dusk=(.07+clamp(l+.34))*rough*(.5+land+.6*cloud);
  const grain=(random()-.5)*(3+diffuse*14);
  const p=4*(i+j*width);
  const rgb=[4+light*158+haze*66+rim*206+city*142+dusk*21,
    10+light*206+haze*156+rim*225+city*186+dusk*39,
    21+light*245+haze*280+rim*250+edge*24+city*210+dusk*73];
  rgb.forEach((c,k)=>rgba[p+k]=Math.round(255*clamp((c+grain)/255)));
  rgba[p+3]=Math.round(255*clamp((1-r)*width/4));
}
await sharp(rgba,{raw:{width,height:width,channels:4}}).webp({quality:96}).toFile("public/orbits/ice.webp");
const sky=Buffer.alloc(1600*800*4);
for(let n=0;n<2200;n++){
  const x=Math.floor(random()*1600),y=Math.floor(random()*800);
  const lum=.09+.89*Math.pow(random(),5);
  const radius=.22+lum*random()*.88;
  for(let j=-5;j<=5;j++)for(let i=-5;i<=5;i++){
    const p=4*(x+i+(y+j)*1600),d=Math.hypot(i,j);
    sky[p]=185;sky[p+1]=217;sky[p+2]=255;
    sky[p+3]=Math.round(255*clamp(lum*(Math.exp(-d*d/(radius*radius))+.18*Math.exp(-d/radius))));
  }
}
await sharp(sky,{raw:{width:1600,height:800,channels:4}}).webp({lossless:true}).toFile("public/orbits/dust.webp");

