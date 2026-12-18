import {decompressRtf,rtfToText} from './rtf.mjs';
import {reconstructEmail} from './email.mjs';
// TNEF attribute and MAPI subset, based on Microsoft MS-OXTNEF.
export const LIMIT = 50 * 1024 * 1024;
const enc = new TextEncoder();
const uview = b => new DataView(b.buffer,b.byteOffset,b.byteLength);
const pad = n => Math.ceil(n / 4) * 4;
const text = (b, cp='windows-1252') => {try{return new TextDecoder(cp).decode(b).replace(/\0+$/,'')}catch{return new TextDecoder('windows-1252').decode(b).replace(/\0+$/,'')}};
function reader(b){let p=0;const v=uview(b);return {get left(){return b.length-p},take(n){if(!Number.isSafeInteger(n)||n<0||n>b.length-p)throw Error('Truncated data');const a=b.subarray(p,p+n);p+=n;return a},u32(){return uview(this.take(4)).getUint32(0,true)},u16(){return uview(this.take(2)).getUint16(0,true)},u8(){return this.take(1)[0]},padded(n){const a=this.take(n);this.take(pad(n)-n);return a}}}
function properties(b,cp,visit){const r=reader(b), count=r.u32();if(count>10000)throw Error('Too many MAPI properties');for(let i=0;i<count;i++){const t=r.u16(),id=r.u16(), base=t&~0x1000,multi=!!(t&0x1000);if(id>=0x8000){r.take(16);const kind=r.u32();if(kind===0)r.take(4);else if(kind===1)r.padded(r.u32());else throw Error('Unknown named property');}const variable=[0x1e,0x1f,0x102,0xd].includes(base);const n=variable||multi?r.u32():1;if(n>10000)throw Error('Too many property values');const width=({0:0,1:0,2:2,3:4,4:4,5:8,6:8,7:8,10:4,11:2,20:8,64:8,72:16})[base];if(!variable&&width===undefined)throw Error('Unsupported MAPI property type 0x'+t.toString(16));for(let j=0;j<n;j++){const v=variable?r.padded(r.u32()):r.padded(width);if(j===0)visit(id,base,v,base===0x1f?text(v,'utf-16le'):base===0x1e?text(v,cp):null);}}}
export function safeName(name){let n=String(name||'attachment').replace(/[\\/]/g,'_').replace(/[\x00-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(0,180)||'attachment';if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(n))n='_'+n;return n;}
const MESSAGE_IID = [7,3,2,0,0,0,0,0,192,0,0,0,0,0,0,70];
const isMessageObject = b => b && MESSAGE_IID.every((x,i)=>b[i]===x);
const MAX_DEPTH=4, MAX_OUTPUT=100*1024*1024;
export function decodeTnef(input,{maxOutputBytes=MAX_OUTPUT}={}){return decode(input,0,Math.min(MAX_OUTPUT,maxOutputBytes),500);}
function decode(input,depth,maxOutputBytes,maxFiles){const b=input instanceof Uint8Array?input:new Uint8Array(input);if(b.length>LIMIT)throw Error('File exceeds 50 MB limit');const r=reader(b);if(r.left<6||r.u32()!==0x223e9f78)throw Error('Not a valid TNEF / winmail.dat file');r.u16();let cp='windows-1252',current=null,subject='',body='',html=null,rtf=null;const files=[],warnings=[],names=new Set();let count=0,outputBytes=0;
function add(name,data,kind='Attachment'){
  if(files.length>=maxFiles||outputBytes+data.length>maxOutputBytes)throw Error('Recovered file limit exceeded');
  const clean=safeName(name);let unique=clean,i=2;
  while(names.has(unique.toLowerCase())){const dot=clean.lastIndexOf('.');unique=dot>0?clean.slice(0,dot)+' ('+i+++')'+clean.slice(dot):clean+' ('+i+++')';}
  names.add(unique.toLowerCase());files.push({name:unique,data,kind});outputBytes+=data.length;
}
function flush(){
  if(!current)return;
  const name=safeName(current.long||current.name||'attachment-'+(files.length+1));
  const object=current.object, message=isMessageObject(object);
  if(current.method===6){
    if(object||current.data)add(name+'.ole.bin',object??current.data,'OLE object (uninterpreted)');
    warnings.push('OLE attachment not interpreted: '+name);
  }else if(current.method===5 || message){
    const stream=message?object.subarray(16):(!object&&current.data&&current.data.length>=4&&uview(current.data).getUint32(0,true)===0x223e9f78?current.data:null);
    const stem=safeName(name.replace(/\.(msg|eml|tnef|dat)$/i,'')).slice(0,64);
    if(!stream){
      if(object||current.data)add(name+'.bin',object??current.data,'Embedded object (uninterpreted)');
      warnings.push('Unrecognized embedded Outlook message: '+name);
    }else{
      add(stem+'.tnef',stream,'Embedded message (original TNEF)');
      if(depth>=MAX_DEPTH)warnings.push('Nested message depth limit reached: '+name+' (original retained).');
      else{
        try{
          const nested=decode(stream,depth+1,maxOutputBytes-outputBytes,maxFiles-files.length);
          for(const f of nested.files){
            const max=180-stem.length-3, dot=f.name.lastIndexOf('.');
            const ext=dot>0&&f.name.length-dot<=16?f.name.slice(dot):'';
            const shortened=f.name.length>max?f.name.slice(0,max-ext.length)+ext:f.name;
            add(stem+' - '+shortened,f.data,'Embedded: '+f.kind);
          }
          for(const w of nested.warnings)warnings.push(name+' → '+w);
          // Generate an explicitly reconstructed EML only when resource limits allow.
          const eml=reconstructEmail(nested);
          if(eml&&files.length<maxFiles&&outputBytes+eml.length<=maxOutputBytes)
            add(stem+'.eml',eml,'Embedded message (reconstructed EML)');
          else warnings.push('Reconstructed email exceeds export limits: '+name+' (original retained).');
          if(nested.subject&&files.length<maxFiles){
            const details=enc.encode('Subject: '+nested.subject+'\n'+(nested.body?'\n'+nested.body:''));
            if(outputBytes+details.length<=maxOutputBytes)add(stem+' - email.txt',details,'Embedded message (text)');
          }
        }catch(e){warnings.push('Could not extract embedded message '+name+': '+e.message+' (original retained).');}
      }
    }
  }else if(object){
    add(name+'.object.bin',object,'Object (uninterpreted)');
    warnings.push('Unrecognized attachment object: '+name);
  }else if(current.data!==undefined)add(name,current.data);
  else warnings.push('Attachment has no supported binary payload.');
  current=null;
}
while(r.left){if(++count>100000)throw Error('Too many attributes');const level=r.u8(),tag=r.u32(),data=r.take(r.u32()),checksum=r.u16();if(level!==1&&level!==2)throw Error('Invalid attribute level');let sum=0;for(const x of data)sum=(sum+x)&65535;if(sum!==checksum)throw Error('TNEF checksum mismatch; file may be damaged');const id=tag&65535;
if(level===1){if(id===0x9007&&data.length>=4){const page=uview(data).getUint32(0,true);cp=page===65001?'utf-8':page===932?'shift_jis':page===936?'gbk':page===949?'euc-kr':page===950?'big5':page===20866?'koi8-r':page>=1250&&page<=1258?'windows-'+page:'windows-1252';if(cp==='windows-1252'&&page!==1252&&page!==20127)warnings.push('Unmapped code page '+page+'; filenames may be imperfect.');}else if(id===0x8004)subject=text(data,cp);else if(id===0x800c)body=text(data,cp);else if(id===0x9003){try{properties(data,cp,(id,t,v,s)=>{if(id===0x0037&&s!==null)subject=s;if(id===0x1000&&s!==null)body=s;if(id===0x1013){if(s!==null)html=enc.encode(s);else if(t===0x102)html=v;}if(id===0x1009&&t===0x102)rtf=v;});}catch(e){warnings.push('Some message properties were not read: '+e.message);}}}
else{if(id===0x9002){flush();current={};continue;}current??={};if(id===0x800f)current.data=data;else if(id===0x8010)current.name=text(data,cp);else if(id===0x9005){try{properties(data,cp,(id,t,v,s)=>{if(id===0x3707&&s!==null)current.long=s;if(id===0x3704&&s!==null)current.name=s;if(id===0x3701&&t===0x102)current.data=v;if(id===0x3701&&t===0xd)current.object=v;if(id===0x3705&&t===3)current.method=uview(v).getUint32(0,true);});}catch(e){warnings.push('Some attachment properties were not read: '+e.message);}}}}
flush();if(html)add('messagebody.html',html,'Email body (HTML)');if(body)add('messagebody.txt',enc.encode(body),'Email body (text)');if(rtf){try{const decoded=decompressRtf(rtf);add('messagebody.rtf',decoded,'Email body (RTF)');if(!body&&!html){try{body=rtfToText(decoded);if(body)add('messagebody.txt',enc.encode(body),'Email body (text preview)');}catch(e){warnings.push('RTF text preview unavailable: '+e.message);}}}catch(e){warnings.push('RTF recovery failed: '+e.message);}}return {files,subject,body,warnings};}
// ZIP STORE: no compression, UTF-8 names, CRC32, standard central directory.
const table=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0});
export function crc32(b){let c=0xffffffff;for(const x of b)c=table[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function makeZip(files){const parts=[],central=[];let offset=0,centralSize=0;for(const f of files){const n=enc.encode(f.name),d=f.data,crc=crc32(d),l=new Uint8Array(30+n.length),c=new Uint8Array(46+n.length),lv=uview(l),cv=uview(c);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x800,true);lv.setUint16(12,33,true);lv.setUint32(14,crc,true);lv.setUint32(18,d.length,true);lv.setUint32(22,d.length,true);lv.setUint16(26,n.length,true);l.set(n,30);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,33,true);cv.setUint32(16,crc,true);cv.setUint32(20,d.length,true);cv.setUint32(24,d.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);c.set(n,46);parts.push(l,d);central.push(c);offset+=l.length+d.length;centralSize+=c.length;}const e=new Uint8Array(22),v=uview(e);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);return new Blob([...parts,...central,e],{type:'application/zip'});}
