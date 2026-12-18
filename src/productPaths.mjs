export function baseSlug(product) {
  return (product.slug || product.name).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0,80).replace(/^-|-$/g, "") || "regalo";
}
export function uniqueSlug(product) {
  const code=encodeURIComponent(product.id.replace(/^local_prod_/, "").slice(0,12)).toLowerCase().replace(/[^a-z0-9]/g,"");
  return baseSlug(product)+"-"+code;
}
export function assignPaths(items,previous) {
  const paths=new Map();
  const used=new Set();
  for(const item of items){
    const slug=previous?.[item.id];
    if(typeof slug==="string" && /^[a-z0-9][a-z0-9-]{0,120}$/.test(slug) && !used.has(slug)){
      paths.set(item.id,slug);
      used.add(slug);
    }
  }
  for(const item of items){
    if(paths.has(item.id)) continue;
    let slug=baseSlug(item);
    if(used.has(slug)) slug=uniqueSlug(item);
    for(let n=2;used.has(slug);n++) slug=uniqueSlug(item)+"-"+n;
    paths.set(item.id,slug);
    used.add(slug);
  }
  return Object.fromEntries(paths);
}
