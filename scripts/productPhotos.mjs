import sharp from "sharp";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {digest,origin} from "./publicCatalog.mjs";
sharp.cache(false);
sharp.concurrency(1);
async function download(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(20000), redirect:"error"});
  if(!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw Error("Foto no disponible "+response.status);
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>16*1024*1024) throw Error("Foto demasiado grande");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function preview(src,filename,old) {
  const cache=".npm-cache/previews/"+filename;
  const dest="dist/compartir/"+filename;
  let bytes=await readFile(cache).catch(()=>null);
  if(!bytes && old.has(filename)) bytes=await download(origin+"/compartir/"+filename).catch(()=>null);
  if(!bytes) {
    let raw;
    if(/^data:image\/(png|jpeg|webp);base64,/.test(src)) raw=Buffer.from(src.split(",")[1],"base64");
    else {
      const url=new URL(src);
      if(!(url.origin===process.env.VITE_SUPABASE_URL && url.pathname.startsWith("/storage/v1/object/public/product-images/")) && url.origin!=="https://images.unsplash.com") throw Error("Fuente no pública");
      raw=await download(url);
    }
    bytes=await sharp(raw,{limitInputPixels:50000000}).rotate().resize(900,900,{fit:"contain",background:"#ffffff"})
      .flatten({background:"#ffffff"}).jpeg({quality:83,mozjpeg:true}).toBuffer();
  }
  await writeFile(cache,bytes);
  await writeFile(dest,bytes);
}
export async function photos(items,prior){
  await Promise.all(["dist/compartir",".npm-cache/previews"].map(dir=>mkdir(dir,{recursive:true})));
  const jobs=[...new Set(items.map(p=>p.image).filter(Boolean))];
  const images=new Map();
  const old=new Set(prior.images);
  async function worker(){
    while(jobs.length){
      const src=jobs.pop();
      const name=digest(src).slice(0,24)+".jpg";
      for(let attempt=1;attempt<=3;attempt++){
        try {await preview(src,name,old); images.set(src,name); break;}
        catch(err){if(attempt===3) console.warn("Sin vista previa",name,err.message.slice(0,55));}
      }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  console.log("Fotos únicas",images.size,"de",new Set(items.map(p=>p.image)).size);
  if(images.size===0) throw Error("No se obtuvo ninguna foto");
  return images;
}
