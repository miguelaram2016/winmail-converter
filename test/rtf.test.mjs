import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decompressRtf,rtfToText,rtfCRC} from '../rtf.mjs';
import {decodeTnef} from '../decoder.mjs';

// Published MS-OXRTFCP section 3.1.1 example: literal and dictionary runs.
const sample=Buffer.from('2d0000002b0000004c5a4675f1c5c7a703000a007263706731323542320af32068656c090020627705b06c647d0a800fa0','hex');
const expected=String.raw`{\rtf1\ansi\ansicpg1252\pard hello world}`+'\r\n';
function mela(src){const raw=Buffer.from(src), header=Buffer.alloc(16);header.writeUInt32LE(raw.length+12);header.writeUInt32LE(raw.length,4);header.writeUInt32LE(0x414c454d,8);return Buffer.concat([header,raw]);}
test('Microsoft compressed RTF reference vector',()=>{assert.equal(rtfCRC(sample.subarray(16)),0xa7c7c5f1);assert.equal(Buffer.from(decompressRtf(sample)).toString(),expected);assert.equal(rtfToText(decompressRtf(sample)),'hello world');});
test('MELA uncompressed body and Unicode text fallback',()=>{const src=String.raw`{\rtf1\ansi\uc1{\fonttbl{\f0 Arial;}}{\*\generator ignored;}caf\'e9 \u9731?\par Second line}`;assert.equal(Buffer.from(decompressRtf(mela(src))).toString(),src);assert.equal(rtfToText(decompressRtf(mela(src))),'café ☃\nSecond line');});
test('rejects truncated, corrupt, and oversized compressed RTF',()=>{assert.throws(()=>decompressRtf(sample.subarray(0,-1)),/length/);const bad=Buffer.from(sample);bad[20]^=1;assert.throws(()=>decompressRtf(bad),/CRC/);const large=Buffer.from(sample);large.writeUInt32LE(9*1024*1024,4);assert.throws(()=>decompressRtf(large),/limit/);});
test('RTF-only TNEF message recovers native RTF plus text',()=>{const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b},u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b};const prop=Buffer.concat([u32(1),u16(0x102),u16(0x1009),u32(1),u32(sample.length),sample,Buffer.alloc((4-sample.length%4)%4)]);const file=Buffer.concat([u32(0x223e9f78),u16(1),Buffer.from([1]),u32(0x69003),u32(prop.length),prop,u16(prop.reduce((a,b)=>(a+b)&65535,0))]);const r=decodeTnef(file);assert.deepEqual(r.files.map(f=>f.name),['messagebody.rtf','messagebody.txt']);assert.equal(r.body,'hello world');assert.equal(r.warnings.length,0);});
