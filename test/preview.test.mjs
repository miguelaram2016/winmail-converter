import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewType} from '../preview.mjs';
const f=(name,data)=>({name,data:Uint8Array.from(data)});
test('raster previews require matching signatures',()=>{assert.equal(previewType(f('a.png',[137,80,78,71,13,10,26,10])),'image/png');assert.equal(previewType(f('a.png',[60,115,118,103])),null);assert.equal(previewType(f('a.jpg',[255,216,255])),'image/jpeg');});
test('active formats are source text only or download only',()=>{for(const ext of ['html','svg','xml'])assert.equal(previewType(f('a.'+ext,[60,62])),'text');assert.equal(previewType(f('a.pdf',[37,80,68,70])),null);assert.equal(previewType(f('a.exe',[77,90])),null);});
