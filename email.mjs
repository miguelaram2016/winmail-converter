// Portable, reconstructed email. Original nested TNEF is exported separately.
// Only plain text is emitted as a message body; HTML/RTF remain inert attachments.
const enc=new TextEncoder(), MAX_MIME_INPUT=12*1024*1024;
function b64(bytes){
  const lines=[];
  for(let i=0;i<bytes.length;i+=57)lines.push(btoa(String.fromCharCode(...bytes.subarray(i,i+57))));
  return lines.join('\r\n');
}
function subjectHeader(subject){
  const words=[];let chunk='';
  for(const ch of Array.from(subject.replace(/[\r\n\x00-\x1f\x7f]/g,' ')).slice(0,200)){
    if(enc.encode(chunk+ch).length>39){words.push('=?UTF-8?B?'+b64(enc.encode(chunk))+'?=');chunk='';}
    chunk+=ch;
  }
  if(chunk)words.push('=?UTF-8?B?'+b64(enc.encode(chunk))+'?=');
  return words.join('\r\n ');
}
function filenameParams(name){
  const ascii=name.replace(/[^a-zA-Z0-9 ._()-]/g,'_').slice(0,100)||'attachment';
  const escaped=Array.from(enc.encode(name),b=>'%'+b.toString(16).toUpperCase().padStart(2,'0')).join('');
  const parts=escaped.match(/.{1,48}/g)||[''];
  return 'filename="'+ascii+'";\r\n '+parts.map((p,i)=>'filename*'+i+'*='+(i===0?"UTF-8''":'')+p).join(';\r\n ');
}
export function reconstructEmail(message){
  const parts=message.files.filter(f=>f.kind==='Attachment'||f.kind==='Embedded message (original TNEF)'||f.kind==='Email body (HTML)'||f.kind==='Email body (RTF)');
  const body=enc.encode(message.body||'');
  if(parts.reduce((n,f)=>n+f.data.length,body.length)>MAX_MIME_INPUT)return null;
  const boundary='winmail-converter-reconstructed-mime';
  const headers=['MIME-Version: 1.0','X-Winmail-Converter: Reconstructed from TNEF'];
  if(message.subject)headers.push('Subject: '+subjectHeader(message.subject));
  headers.push('Content-Type: multipart/mixed; boundary="'+boundary+'"');
  const lines=[...headers,'','This message was reconstructed from an embedded Outlook message.','--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',b64(body)];
  for(const f of parts){
    lines.push('--'+boundary,'Content-Type: application/octet-stream','Content-Transfer-Encoding: base64','Content-Disposition: attachment; '+filenameParams(f.name),'',b64(f.data));
  }
  lines.push('--'+boundary+'--','');
  return enc.encode(lines.join('\r\n'));
}
