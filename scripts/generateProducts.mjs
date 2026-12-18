import { readFile, writeFile, mkdir } from "node:fs/promises";
import { catalog, previous, origin, digest } from "./publicCatalog.mjs";
import { photos } from "./productPhotos.mjs";
import { assignPaths, uniqueSlug } from "../src/productPaths.mjs";

const escape = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const json = data => JSON.stringify(data).replaceAll("<","\\u003c");
const clean = s => (s || "").trim().replace(/\s+/g," ");
const items = await catalog();
const prior = await previous();
const fingerprint = digest(JSON.stringify(items));
const paths = assignPaths(items,prior.paths);
const images = await photos(items,prior);
const pathFor = p => "/productos/"+paths[p.id]+"/";
const used = new Set(Object.values(paths));
const home = (await readFile("dist/index.html","utf8")).replace("</head>",()=>`<script type="application/json" id="shop-paths">${json(paths)}</script></head>`);
const withContent = (shell,body) => shell.replace('<div id="root"></div>',()=>`<div id="root">${body}</div>`);
const links = items.map(p=>`<li><a href="${pathFor(p)}">${escape(p.name)}</a></li>`).join("");
await writeFile("dist/index.html",withContent(home,`<noscript><main><h1>Regalería Shop</h1><ul>${links}</ul></main></noscript>`));
await writeFile("dist/404.html",home.replace('content="index,follow"', 'content="noindex,follow"'));
const urls=[origin+"/"];
for(const p of items){
  const path=pathFor(p);
  const url=origin+path;
  urls.push(url);
  const title=clean(p.title) || p.name+" | Regalería Shop";
  const description=(clean(p.description) || `Conocé ${p.name} en Regalería Shop. Explorá ${p.category || "nuestro catálogo"}, consultá las opciones disponibles y coordiná el retiro o envío de tu regalo.`).slice(0,200);
  const image=images.has(p.image)?origin+"/compartir/"+images.get(p.image):origin+"/brand/icon.png";
  const available = p.variants.filter(v=>v.available);
  const price=Math.min(...(available.length ? available : p.variants).map(v=>v.price).filter(v=>Number.isFinite(v)&&v>0));
  const product = {
    "@context":"https://schema.org","@type":"Product",name:p.name,url,description,image,category:p.category,
    offers:Number.isFinite(price)?{"@type":"Offer",url,priceCurrency:"ARS",price,availability:"https://schema.org/"+(available.length?"InStock":"OutOfStock")}:undefined
  };
  const tags = [
    ["og:title",title],["og:description",description],["og:type","product"],["og:url",url],
    ["og:image",image],["og:image:alt",p.name],["og:locale","es_AR"],
    ...(images.has(p.image)?[["og:image:type","image/jpeg"],["og:image:width","900"],["og:image:height","900"]]:[])
  ].map(([key,value])=>`<meta property="${key}" content="${escape(value)}">`).join("\n");
  const head=`<title>${escape(title)}</title>
    <link rel="canonical" href="${url}">
    <meta name="description" content="${escape(description)}">
    ${tags}
    <meta name="twitter:card" content="summary_large_image">
    <script type="application/ld+json" id="product-schema" data-id="${escape(p.id)}">${json(product)}</script>`;
  const shell=home.replace(/<meta (?:name="description"|property="og:(?:title|type|description|url)") [^>]*>|<link rel="canonical"[^>]*>/g,"")
    .replace(/<title>.*?<\/title>/,()=>head);
  const body=`<main><a href="/">Regalería Shop</a><h1>${escape(p.name)}</h1>
    <img src="${image}" width="400" style="max-width:100%" alt="${escape(p.name)}">
    <p>${escape(description)}</p><p>${product.offers?price.toLocaleString("es-AR",{style:"currency",currency:"ARS"}):""} · ${available.length?"Disponible":"Sin stock"}</p></main>`;
  const html=withContent(shell,body);
  if(!html.includes("<h1>") || html.match(/rel="canonical"/g)?.length!==1 || !html.includes("product-schema")) throw Error("Plantilla incompatible");
  await mkdir("dist"+path,{recursive:true});
  await writeFile("dist"+path+"index.html",html);
  // Links copied between catalog syncs also receive a preview and the same canonical.
  const alias = uniqueSlug(p);
  if (!used.has(alias)) {
    used.add(alias);
    const folder = "dist/productos/"+alias;
    await mkdir(folder,{recursive:true});
    await writeFile(folder+"/index.html",html);
  }
}
await writeFile("dist/sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url=>`<url><loc>${url}</loc></url>`).join("\n")}</urlset>`);
await writeFile("dist/productos.json",json({paths,images:[...images.values()],fingerprint,commit:process.env.GITHUB_SHA,complete:items.every(p=>!p.image || images.has(p.image))}));
console.log("Fichas públicas generadas",items.length);
