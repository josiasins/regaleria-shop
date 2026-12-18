import { createHash } from "node:crypto";
export const origin = "https://regaleriashop.com";
export const digest = text => createHash("sha256").update(text).digest("hex");
export async function catalog() {
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  const response = await fetch(process.env.VITE_SUPABASE_URL + "/rest/v1/rpc/get_public_catalog", {
    headers: {apikey:key, Authorization:"Bearer "+key}, signal:AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error("Falló la lectura del catálogo público: "+response.status);
  const items = (await response.json()).filter(p=>p.publishable === true).map(p=>({
    id:p.id, name:p.name.trim(), slug:p.slug, category:p.category, title:p.seoTitle,
    description:p.seoDescription || p.description, image:p.imageUrl || p.imageUrls?.[0],
    variants:p.variants.map(v=>({price:v.webPrice ?? v.price, available:v.stock>0}))
  })).sort((a,b)=>a.id.localeCompare(b.id));
  if (!items.length || items.some(p=>!p.id || !p.name) || new Set(items.map(p=>p.id)).size !== items.length) throw Error("Catálogo incompleto");
  return items;
}
export async function previous() {
  const res = await fetch(origin+"/productos.json",{signal:AbortSignal.timeout(20000),cache:"no-store"});
  if(res.status === 404) return {paths:{}};
  if(!res.ok) throw Error("No se pudo recuperar el índice publicado");
  const manifest=await res.json();
  if(!manifest.paths) throw Error("Índice inválido");
  return manifest;
}
