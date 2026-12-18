import {test} from 'node:test';import assert from 'node:assert/strict';import {decodeTnef,makeZip,safeName,crc32} from '../decoder.mjs';import {writeFileSync} from 'node:fs';
const bytes=s=>Buffer.from(s),u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b},u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b},cat=(...b)=>Buffer.concat(b),attr=(l,t,d)=>cat(Buffer.from([l]),u32(t),u32(d.length),d,u16(d.reduce((s,x)=>(s+x)&65535,0))),file=(...a)=>cat(u32(0x223e9f78),u16(1),...a),rend=()=>attr(2,0x69002,Buffer.alloc(14)),title=n=>attr(2,0x18010,bytes(n+'\0')),data=d=>attr(2,0x6800f,d),prop=(id,type,d)=>cat(u16(type),u16(id),u32(1),u32(d.length),d,Buffer.alloc((4-d.length%4)%4)),props=(...p)=>cat(u32(p.length),...p);
test('extracts original bytes and message body',()=>{const payload=Buffer.from([0,255,7]);const r=decodeTnef(file(attr(1,0x2800c,bytes('hello\0')),rend(),title('a.pdf'),data(payload)));assert.deepEqual(r.files.map(f=>f.name),['a.pdf','messagebody.txt']);assert.deepEqual(Buffer.from(r.files[0].data),payload);assert.equal(r.body,'hello');});
test('MAPI Unicode filename, binary data and HTML body',()=>{const r=decodeTnef(file(attr(1,0x69003,props(prop(0x1013,0x102,bytes('<b>hi</b>')))),rend(),attr(2,0x69005,props(prop(0x3707,0x1f,Buffer.from('résumé.pdf\0','utf16le')),prop(0x3701,0x102,bytes('PDF'))))));assert.deepEqual(r.files.map(f=>f.name),['résumé.pdf','messagebody.html']);assert.equal(Buffer.from(r.files[1].data).toString(),'<b>hi</b>');});
test('rejects incorrect signature, truncation and checksum',()=>{assert.throws(()=>decodeTnef(bytes('abcdef')),/valid TNEF/);const b=file(rend(),title('x'),data(bytes('a')));assert.throws(()=>decodeTnef(b.subarray(0,-1)),/Truncated/);b[b.length-1]^=1;assert.throws(()=>decodeTnef(b),/checksum/);});
test('names are sanitized and case-insensitive duplicates disambiguated',()=>{const r=decodeTnef(file(rend(),title('../file.txt'),data(bytes('a')),rend(),title('../FILE.txt'),data(bytes('b'))));assert.equal(r.files[0].name,'_file.txt');assert.equal(r.files[1].name,'_FILE (2).txt');assert.equal(safeName('CON.txt'),'_CON.txt');});
test('unsupported MAPI retains legacy data and warns',()=>{const r=decodeTnef(file(rend(),title('x'),data(bytes('a')),attr(2,0x69005,cat(u32(1),u16(0x77),u16(0x4444)))));assert.equal(r.files.length,1);assert.equal(r.warnings.length,1);});
test('ZIP signatures and CRC',async()=>{assert.equal(crc32(bytes('123456789')),0xcbf43926);const z=Buffer.from(await makeZip([{name:'résumé.txt',data:bytes('hello')}]).arrayBuffer());assert.equal(z.readUInt32LE(0),0x04034b50);assert.equal(z.readUInt32LE(z.length-22),0x06054b50);if(process.env.ZIP_TEST_PATH)writeFileSync(process.env.ZIP_TEST_PATH,z);});

const iid=Buffer.from('0703020000000000c000000000000046','hex');
const fixed=(id,n)=>cat(u16(3),u16(id),u32(n));
const embedded=(name,stream,interfaceId=iid,method=5)=>[rend(),title(name),attr(2,0x69005,props(fixed(0x3705,method),prop(0x3701,0xd,cat(interfaceId,stream))))];
test('embedded IMessage exports original TNEF, recovered files and reconstructed EML',()=>{
 const payload=Buffer.from([0,255,10,34]);
 const child=file(attr(1,0x18004,bytes('Nested subject\0')),attr(1,0x2800c,bytes('Nested body\0')),rend(),title('a.bin'),data(payload));
 const r=decodeTnef(file(...embedded('forward.msg',child)));
 assert.deepEqual(r.warnings,[]);
 const byName=Object.fromEntries(r.files.map(f=>[f.name,f]));
 assert.deepEqual(Buffer.from(byName['forward.tnef'].data),child);
 assert.deepEqual(Buffer.from(byName['forward - a.bin'].data),payload);
 assert.equal(Buffer.from(byName['forward - messagebody.txt'].data).toString(),'Nested body');
 const eml=Buffer.from(byName['forward.eml'].data);
 assert.match(eml.toString(),/Subject: =\?UTF-8\?B\?TmVzdGVkIHN1YmplY3Q=\?=/);
 assert.ok(eml.toString().includes(payload.toString('base64')));
 assert.ok(eml.toString().includes(bytes('Nested body').toString('base64')));
 if(process.env.EML_TEST_PATH)writeFileSync(process.env.EML_TEST_PATH,eml);
});
test('nested messages preserve images and resolve duplicates and unsafe names',()=>{
 const png=Buffer.from([137,80,78,71,13,10,26,10]);
 const child=file(rend(),title('../image.png'),data(png),rend(),title('../IMAGE.png'),data(png));
 const root=file(...embedded('../forward.msg',file(...embedded('inner.msg',child))),...embedded('../FORWARD.msg',child));
 const r=decodeTnef(root);
 assert.equal(new Set(r.files.map(f=>f.name.toLowerCase())).size,r.files.length);
 assert.ok(r.files.every(f=>!/[\\/]/.test(f.name)));
 assert.equal(r.files.filter(f=>f.name.endsWith('.png')).length,4);
 assert.ok(r.files.filter(f=>f.name.endsWith('.png')).every(f=>Buffer.from(f.data).equals(png)));
});
test('damaged nested message retains original, warns and preserves other files',()=>{
 const child=file(rend(),title('a.txt'),data(bytes('a')));child[child.length-1]^=1;
 const r=decodeTnef(file(...embedded('broken.msg',child),rend(),title('good.txt'),data(bytes('good'))));
 assert.deepEqual(r.files.map(f=>f.name),['broken.tnef','good.txt']);
 assert.deepEqual(Buffer.from(r.files[0].data),child);
 assert.match(r.warnings[0],/checksum mismatch/);
});
test('unknown object IID and OLE remain inert binary downloads',()=>{
 const unknown=Buffer.alloc(16), payload=bytes('opaque');
 const r=decodeTnef(file(...embedded('unknown.msg',payload,unknown),...embedded('object',payload,iid,6)));
 assert.deepEqual(r.files.map(f=>f.name),['unknown.msg.bin','object.ole.bin']);
 assert.equal(r.warnings.length,2);
 assert.deepEqual(Buffer.from(r.files[1].data),cat(iid,payload));
});
test('recursive depth and output limits preserve original nested streams',()=>{
 let child=file(rend(),title('bottom.txt'),data(bytes('a')));
 for(let i=0;i<8;i++)child=file(...embedded('layer'+i+'.msg',child));
 const r=decodeTnef(child);
 assert.ok(r.warnings.some(w=>/depth limit/.test(w)));
 assert.ok(!r.files.some(f=>f.name.includes('bottom.txt')));
 const small=file(rend(),title('a.bin'),data(Buffer.alloc(128)));
 const limited=decodeTnef(file(...embedded('small.msg',small)),{maxOutputBytes:small.length});
 assert.deepEqual(limited.files.map(f=>f.name),['small.tnef']);
 assert.match(limited.warnings[0],/limit exceeded/);
});
test('long nested attachment names keep their file extension',()=>{
 const child=file(rend(),title('a'.repeat(170)+'.png'),data(bytes('x')));
 const r=decodeTnef(file(...embedded('b'.repeat(64)+'.msg',child)));
 assert.ok(r.files.some(f=>f.name.endsWith('.png')&&f.name.length<=180));
});
