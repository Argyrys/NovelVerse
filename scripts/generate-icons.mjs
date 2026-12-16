import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

function crc32(buf) {
  let c = ~0 >>> 0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
  }
  return (~c) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function png(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const o = y * (width * 4 + 1) + 1 + x * 4;
      raw[o] = rgba[i]; raw[o+1] = rgba[i+1]; raw[o+2] = rgba[i+2]; raw[o+3] = rgba[i+3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8]=8; ihdr[9]=6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function set(px, w, x, y, r,g,b,a=255) { if(x<0||y<0||x>=w||y>=w) return; const i=(y*w+x)*4; px[i]=r; px[i+1]=g; px[i+2]=b; px[i+3]=a; }
function fillRect(px,w,x0,y0,x1,y1,r,g,b,a=255){ for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) set(px,w,x,y,r,g,b,a); }

function drawIcon(size) {
  const px = Buffer.alloc(size*size*4);
  // background #0D0F14
  for(let i=0;i<size*size;i++){ px[i*4]=0x0D; px[i*4+1]=0x0F; px[i*4+2]=0x14; px[i*4+3]=255; }
  // rounded-ish border glow
  const pad = Math.round(size*0.08);
  const r = Math.round(size*0.18);
  // purple rounded rect border
  for(let y=pad;y<size-pad;y++) for(let x=pad;x<size-pad;x++){
    const dx = Math.min(x-pad, size-pad-1-x); const dy = Math.min(y-pad, size-pad-1-y);
    // inside rounded corner
    const cx = dx < r && dy < r ? (r-dx)*(r-dx)+(r-dy)*(r-dy) : 0;
    if (cx > r*r) continue;
    // border ring
    const thickness = Math.max(2, Math.round(size*0.018));
    const innerPad = pad+thickness;
    const inDx = Math.min(x-innerPad, size-innerPad-1-x); const inDy = Math.min(y-innerPad, size-innerPad-1-y);
    const ir = Math.max(0, r-thickness);
    const inCorner = inDx < ir && inDy < ir ? (ir-inDx)*(ir-inDx)+(ir-inDy)*(ir-inDy) : 0;
    const insideInner = x>=innerPad && x<size-innerPad && y>=innerPad && y<size-innerPad && inCorner <= ir*ir;
    if(!insideInner) { set(px,size,x,y,0x9B,0x7B,0xFF,255); }
  }
  // draw "N"
  const left = Math.round(size*0.30), right = Math.round(size*0.70);
  const top = Math.round(size*0.28), bottom = Math.round(size*0.72);
  const stroke = Math.max(3, Math.round(size*0.085));
  // left vertical
  fillRect(px,size,left,top,left+stroke,bottom,0xF4,0xF2,0xFA);
  // right vertical
  fillRect(px,size,right-stroke,top,right,bottom,0xF4,0xF2,0xFA);
  // diagonal
  for(let y=top;y<bottom;y++){
    const t = (y-top)/(bottom-top);
    const xCenter = Math.round(left + stroke/2 + t * (right-left-stroke));
    for(let sx=-Math.ceil(stroke/2); sx<=Math.ceil(stroke/2); sx++) set(px,size,xCenter+sx,y,0x9B,0x7B,0xFF,255);
  }
  // redraw verticals on top for crispness
  fillRect(px,size,left,top,left+stroke,bottom,0xF4,0xF2,0xFA);
  fillRect(px,size,right-stroke,top,right,bottom,0xF4,0xF2,0xFA);
  // small accent dot (gold) top-right
  const dotR = Math.max(2, Math.round(size*0.035));
  const dcx = Math.round(size*0.72), dcy = Math.round(size*0.30);
  for(let y=dcy-dotR;y<=dcy+dotR;y++) for(let x=dcx-dotR;x<=dcx+dotR;x++) if((x-dcx)*(x-dcx)+(y-dcy)*(y-dcy)<=dotR*dotR) set(px,size,x,y,0xE5,0xB8,0x6B,255);
  return png(size,size,px);
}

mkdirSync('public/icons', { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(`public/icons/icon-${size}.png`, drawIcon(size));
  console.log('wrote icon-' + size);
}
// apple touch icon 180
writeFileSync('public/icons/apple-touch-icon.png', drawIcon(180));
console.log('wrote apple-touch-icon');
