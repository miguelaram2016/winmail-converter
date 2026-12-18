import {rtfToText} from './rtf.mjs';
import {previewType} from './preview.mjs';
import {decodeTnef,makeZip,LIMIT,safeName} from './decoder.mjs';
const $=id=>document.getElementById(id);let files=[],generation=0;const format=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
let thumbnailUrls=[];let previewUrl;function closePreview(){if($('viewer').open)$('viewer').close();if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$('preview-content').replaceChildren();}
$('close-preview').onclick=closePreview;$('viewer').addEventListener('close',()=>{if($('viewer').open)return;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$('preview-content').replaceChildren();});
function preview(f,type){closePreview();$('preview-title').textContent=f.name;const el=document.createElement(type==='text'?'pre':'img');if(type==='text'){try{el.textContent=f.name.toLowerCase().endsWith('.rtf')?rtfToText(f.data):new TextDecoder().decode(f.data.subarray(0,100000));}catch{el.textContent='Readable RTF preview unavailable. Download the original file.';}}else{previewUrl=URL.createObjectURL(new Blob([f.data],{type}));el.src=previewUrl;el.alt=f.name;} $('preview-content').append(el);$('viewer').showModal();}
function clear(){closePreview();for(const u of thumbnailUrls)URL.revokeObjectURL(u);thumbnailUrls=[];files=[];$('rows').replaceChildren();$('warnings').replaceChildren();$('warnings').hidden=true;$('body').textContent='';$('body').hidden=true;$('subject').textContent='';$('results').hidden=true;$('zip').disabled=true;$('status').textContent='';$('status').className='';}
async function open(inputs){
 const list=Array.from(inputs);if(!list.length)return;const token=++generation;clear();$('drop').hidden=false;
 if(list.length>20||list.some(f=>f.size>LIMIT)||list.reduce((n,f)=>n+f.size,0)>100*1024*1024){$('status').textContent='Choose up to 20 files, 50 MB each and 100 MB total.';return;}
 let successes=0, outputBytes=0;const subjects=[];
 function warn(message){const li=document.createElement('li');li.textContent=message;$('warnings').append(li);}
 for(const [i,file] of list.entries()){
 $('status').textContent='Reading '+file.name+' ('+(i+1)+'/'+list.length+')…';
 try{const buffer=await file.arrayBuffer();if(token!==generation)return;const result=decodeTnef(buffer,{maxOutputBytes:100*1024*1024-outputBytes});outputBytes+=result.files.reduce((n,f)=>n+f.data.length,0);successes++;
 const folder=String(i+1).padStart(2,'0')+'-'+safeName(file.name);
 if(list.length>1){const heading=document.createElement('tr'),cell=document.createElement('th'),zip=document.createElement('button');cell.colSpan=3;cell.textContent=file.name+(result.subject?' — '+result.subject:'');zip.className='secondary';zip.textContent='Download group ZIP';zip.disabled=!result.files.length;zip.onclick=()=>download(makeZip(result.files),folder+'.zip');cell.append(' ',zip);heading.append(cell);$('rows').append(heading);}
 for(const f of result.files)files.push(list.length>1?{...f,name:folder+'/'+f.name}:f);
 for(const f of result.files){const row=document.createElement('tr'),name=document.createElement('td'),size=document.createElement('td'),action=document.createElement('td'),btn=document.createElement('button');name.textContent=f.name;if(f.kind.includes('Embedded message (')){const label=document.createElement('small');label.textContent=f.kind.replace(/^Embedded: /,'');name.append(label);}size.textContent=format(f.data.length);btn.className='download';btn.textContent='Download';btn.setAttribute('aria-label','Download '+f.name);btn.onclick=()=>download(new Blob([f.data],{type:'application/octet-stream'}),f.name);const type=previewType(f);if(type&&type.startsWith('image/')&&thumbnailUrls.length<50){const img=document.createElement('img');img.className='thumbnail';img.loading='lazy';img.alt='';const u=URL.createObjectURL(new Blob([f.data],{type}));thumbnailUrls.push(u);img.src=u;name.prepend(img);}if(type){const p=document.createElement('button');p.className='secondary';p.textContent='Preview';p.onclick=()=>preview(f,type);action.append(p);}action.append(btn);row.append(name,size,action);$('rows').append(row);}
 for(const w of result.warnings)warn(file.name+': '+w);
 if(result.subject)subjects.push(result.subject);
 if(list.length===1&&result.body){$('body').textContent=result.body.slice(0,100000);$('body').hidden=false;}
 }catch(e){if(token!==generation)return;warn(file.name+': '+e.message);}
 }
 $('warnings').hidden=!$('warnings').children.length;$('status').textContent='Decoded '+successes+' of '+list.length+' source files';$('summary').textContent=files.length+' recovered files';$('subject').textContent=list.length===1&&subjects.length?'Subject: '+subjects[0]:'';$('zip').disabled=!files.length;$('drop').hidden=true;$('results').hidden=false;
}
$('file').addEventListener('change',e=>{const list=Array.from(e.target.files);e.target.value='';open(list);});$('drop').addEventListener('dragover',e=>{e.preventDefault();$('drop').classList.add('active');});$('drop').addEventListener('dragleave',()=> $('drop').classList.remove('active'));$('drop').addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('active');open(e.dataTransfer.files);});$('zip').onclick=()=>{if(files.length)download(makeZip(files),'all_files.zip');};$('reset').onclick=()=>{generation++;clear();$('drop').hidden=false;$('file').focus();};
