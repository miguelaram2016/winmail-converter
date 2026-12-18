// MS-OXRTFCP: LZFu / MELA decoding, with bounded allocations.
const INITIAL = String.raw`{\rtf1\ansi\mac\deff0\deftab720{\fonttbl;}{\f0\fnil \froman \fswiss \fmodern \fscript \fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\colortbl\red0\green0\blue0` + '\r\n' + String.raw`\par \pard\plain\f0\fs20\b\i\u\tab\tx`;
const MAX_RTF = 8 * 1024 * 1024;
export function rtfCRC(bytes) {
  let c = 0;
  for (const x of bytes) {
    c ^= x;
    for (let i=0;i<8;i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  }
  return c >>> 0;
}
export function decompressRtf(data) {
  if(data.length<16) throw Error('Truncated compressed RTF header');
  const v = new DataView(data.buffer,data.byteOffset,data.byteLength);
  const size=v.getUint32(0,true),raw=v.getUint32(4,true),magic=v.getUint32(8,true);
  if(size+4!==data.length) throw Error('Invalid compressed RTF length');
  if(raw>MAX_RTF) throw Error('RTF exceeds 8 MB recovery limit');
  const payload=data.subarray(16);
  if(magic===0x414c454d) {
    if(payload.length!==raw) throw Error('Uncompressed RTF length mismatch');
    return payload.slice();
  }
  if(magic!==0x75465a4c) throw Error('Unknown RTF compression type');
  if(rtfCRC(payload)!==v.getUint32(12,true)) throw Error('Compressed RTF CRC mismatch');
  const dict=new Uint8Array(4096);dict.fill(32);
  dict.set(new TextEncoder().encode(INITIAL));
  let write=INITIAL.length, pos=0, outPos=0;
  const output=new Uint8Array(raw);
  function emit(x){if(outPos>=raw)throw Error('RTF output exceeds declared length');output[outPos++]=x;dict[write]=x;write=(write+1)&4095;}
  while(pos<payload.length){
    const control=payload[pos++];
    for(let bit=0;bit<8;bit++){
      if(pos>=payload.length)throw Error('Missing RTF end marker');
      if(control&(1<<bit)){
        if(pos+2>payload.length)throw Error('Truncated RTF reference');
        const word=(payload[pos++]<<8)|payload[pos++];let read=word>>>4;
        if(read===write){if(outPos!==raw)throw Error('RTF output length mismatch');return output;}
        for(let n=(word&15)+2;n>0;n--){emit(dict[read]);read=(read+1)&4095;}
      }else emit(payload[pos++]);
    }
  }
  throw Error('Missing RTF end marker');
}
// Readable text only. No HTML, embedded objects, links, images, or fields executed.
// This deliberately omits advanced RTF layout and destinations.
const skipped = new Set(['fonttbl','colortbl','stylesheet','info','pict','object','objdata','filetbl','listtable','listoverridetable','generator','header','footer','headerl','headerr','footerl','footerr','fldinst','annotation','datastore','themedata','xmlnstbl','htmltag','nonshppict','shppict','shp','shpinst','shprslt','fontemb','fontfile','colorschememapping','latentstyles','rsidtbl','factoidname','revtbl']);
export function rtfToText(data, limit=100000) {
  if(data.length>MAX_RTF)throw Error('RTF exceeds preview limit');
  // Latin-1-like byte mapping without Windows-1252 transformation until
  // the current code page is known.
  let src='';
  for(let p=0;p<data.length;p+=16384)src+=String.fromCharCode(...data.subarray(p,p+16384));
  if(!src.startsWith('{\\rtf')) throw Error('Not an RTF document');
  let state={skip:false,uc:1,cp:'windows-1252'}, stack=[],out='',fallback=0,i=0;
  const add=s=>{if(!state.skip&&out.length<limit)out+=s.slice(0,limit-out.length);};
  function literal(byte){if(fallback){fallback--;return;}let s;try{s=new TextDecoder(state.cp).decode(Uint8Array.of(byte));}catch{s=new TextDecoder('windows-1252').decode(Uint8Array.of(byte));}add(s);}
  while(i<src.length&&out.length<limit){
    const ch=src[i++];
    if(ch==='{'){if(stack.length>=256)throw Error('RTF nesting limit exceeded');stack.push({...state});continue;}
    if(ch==='}'){if(!stack.length)throw Error('Unbalanced RTF groups');state=stack.pop();fallback=0;continue;}
    if(ch==='\r'||ch==='\n')continue;
    if(ch!=='\\'){literal(ch.charCodeAt(0));continue;}
    if(i>=src.length)break;
    const next=src[i++];
    if(next==='*'){state.skip=true;continue;}
    if(next==='\\'||next==='{'||next==='}'){literal(next.charCodeAt(0));continue;}
    if(next==="'"){const h=src.slice(i,i+2);if(!/^[0-9a-f]{2}$/i.test(h))throw Error('Invalid RTF hex escape');i+=2;literal(parseInt(h,16));continue;}
    if(!/[a-z]/i.test(next)){if(next==='~')add('\u00a0');else if(next==='_')add('\u2011');continue;}
    let word=next;while(i<src.length&&/[a-z]/i.test(src[i])){if(word.length<64)word+=src[i];i++;}
    let number='';if(src[i]==='-')number+=src[i++];while(i<src.length&&/[0-9]/.test(src[i])){if(number.length<20)number+=src[i];i++;}
    const n=number&&number!=='-'?Number(number):null;
    if(src[i]===' ')i++;
    if(skipped.has(word)){state.skip=true;continue;}
    if(word==='bin'){if(!Number.isSafeInteger(n)||n<0||n>src.length-i)throw Error('Invalid RTF binary data');i+=n;continue;}
    if(word==='uc'&&n!==null){state.uc=Math.min(32,Math.max(0,n));continue;}
    if(word==='ansicpg'&&n>=1250&&n<=1258){state.cp='windows-'+n;continue;}
    if(word==='u'&&Number.isInteger(n)){add(String.fromCharCode(n&65535));fallback=state.uc;continue;}
    if(word==='par'||word==='line')add('\n');else if(word==='tab')add('\t');
    else if(word==='emdash')add('—');else if(word==='endash')add('–');else if(word==='bullet')add('•');
    else if(word==='lquote')add('‘');else if(word==='rquote')add('’');else if(word==='ldblquote')add('“');else if(word==='rdblquote')add('”');
  }
  return out.trim();
}
