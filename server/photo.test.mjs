// @vitest-environment node
import { expect, it, vi } from "vitest";
import sharp from "sharp";
import { compressGenerated, makeVariants, readImage } from "./photo.mjs";
import { photoJob } from "./photoQueue.mjs";

it("bounds downloads even without content-length", async () => {
  await expect(readImage(new Response("x", {headers:{"content-length":"16000000"}}))).rejects.toMatchObject({statusCode:413});
  const chunk = new Uint8Array(1024*1024);
  const response = new Response(new ReadableStream({pull(c){c.enqueue(chunk);}}));
  await expect(readImage(response)).rejects.toMatchObject({statusCode:413});
  expect(await readImage(new Response("ok"))).toEqual(Buffer.from("ok"));
});

it("reuses the full WebP and emits only smaller sizes with accurate widths", async () => {
  const input = await sharp({create:{width:1024,height:600,channels:3,noise:{type:"gaussian",mean:120,sigma:30}}}).png().toBuffer();
  const result = await compressGenerated(input);
  expect(result.format).toBe("webp");
  expect(result.bytes.length).toBeLessThan(input.length);
  const rows = await makeVariants(result.bytes,"original",async (bytes,width)=>{
    expect((await sharp(bytes).metadata()).width).toBe(width);
    return {width, url:"small"};
  });
  expect(rows.map(row=>row.width)).toEqual([320,640,1024]);
  expect(rows.at(-1).url).toBe("original");
});

it("does not upscale or duplicate tiny images", async () => {
  const bytes = await sharp({create:{width:120,height:80,channels:4,background:"#0000"}}).webp().toBuffer();
  const upload=vi.fn();
  expect(await makeVariants(bytes,"source",upload)).toEqual([{width:120,url:"source",bytes:bytes.length}]);
  expect(upload).not.toHaveBeenCalled();
});

it("limits concurrent work, rejects overflow and recovers after failure", async () => {
  let active=0, max=0;
  const jobs=Array.from({length:10},(_,i)=>photoJob("test",async ()=>{
    active++;
    max=Math.max(active,max);
    await new Promise(resolve=>setTimeout(resolve,2));
    active--;
    if (!i) throw Error("test");
    return i;
  }));
  const results=await Promise.allSettled(jobs);
  expect(max).toBe(1);
  expect(results[0].status).toBe("rejected");
  expect(results[8].value).toBe(8);
  expect(results[9].reason.statusCode).toBe(503);
  expect(await photoJob("test",()=>1)).toBe(1);
});

it("handles an authorized upload using only simulated storage, then rejects a seller", async () => {
  const { handleImageOptimizationRequest } = await import("./imageAssets.mjs");
  const { Readable } = await import("node:stream");
  const host = "https://fixture.invalid";
  const sourceUrl = host + "/photo.webp";
  const bytes = await sharp({create:{width:800,height:600,channels:3,noise:{type:"gaussian",mean:120,sigma:30}}}).webp().toBuffer();
  let role = "dueno";
  const uploads = [];
  const saves = [];
  const request = async () => {
    const req = Readable.from([Buffer.from(JSON.stringify({sourceUrl}))]);
    req.method = "POST";
    req.headers = { authorization:"Bearer simulated" };
    const res = { setHeader(){}, end(raw){this.data=JSON.parse(raw);} };
    await handleImageOptimizationRequest(req,res);
    return res;
  };
  try {
    vi.stubEnv("VITE_SUPABASE_URL", host);
    vi.stubEnv("VITE_SUPABASE_ANON_KEY","fixture");
    vi.stubGlobal("fetch",async (url,opts)=>{
      const path = new URL(url).pathname;
      if(path==="/auth/v1/user") return Response.json({id:"fake"});
      if(path.endsWith("/current_app_role")) return Response.json(role);
      if(String(url)===sourceUrl) return new Response(bytes,{headers:{"content-type":"image/webp"}});
      if(path.includes("/product-images/optimized/")){
        uploads.push((await sharp(opts.body).metadata()).width);
        return Response.json({});
      }
      if(path.endsWith("/save_image_asset")){
        saves.push(JSON.parse(opts.body));
        return new Response(null,{status:204});
      }
      throw Error("Unexpected request");
    });
    expect((await request()).statusCode).toBe(200);
    expect(uploads).toEqual([320,640]);
    expect(saves[0].generated_variants.at(-1).url).toBe(sourceUrl);
    role="vendedor";
    expect((await request()).statusCode).toBe(403);
    expect(saves).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
