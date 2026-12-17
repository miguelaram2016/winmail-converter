// Allow only known raster signatures; never render active document formats.
export function previewType(f){
 const b=f.data, ext=f.name.split('.').pop().toLowerCase();
 if(b.length>20*1024*1024)return null;
 const match=(...a)=>a.every((v,i)=>b[i]===v);
 if(ext==='png'&&match(137,80,78,71,13,10,26,10))return 'image/png';
 if(['jpg','jpeg'].includes(ext)&&match(255,216,255))return 'image/jpeg';
 if(ext==='gif'&&match(71,73,70,56)&&[55,57].includes(b[4])&&b[5]===97)return 'image/gif';
 if(ext==='webp'&&match(82,73,70,70)&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80)return 'image/webp';
 if(ext==='bmp'&&match(66,77))return 'image/bmp';
 if(['txt','csv','json','html','htm','xml','svg','rtf','log'].includes(ext))return 'text';
 return null;
}
