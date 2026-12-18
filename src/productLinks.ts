import type { Product } from "./types";

import { uniqueSlug } from "./productPaths.mjs";

const paths: Record<string,string> = JSON.parse(document.getElementById("shop-paths")?.textContent || "{}");
const ids = new Map(Object.entries(paths).map(([id, slug]) => [slug, id]));

export function productLink(product: Product) {
  return "/productos/" + (paths[product.id] || uniqueSlug(product)) + "/";
}

export function currentProductId(products: Product[] = []) {
  const slug = location.pathname.match(/^\/productos\/([^/]+)\/?$/)?.[1];
  if (slug) return ids.get(slug) ?? products.find(p => uniqueSlug(p) === slug)?.id ?? "";
  const value = new URLSearchParams(location.search).get("producto");
  return value === null ? null : value.slice(value.indexOf("~") + 1);
}

export function publicLink(path: string) {
  return "https://" + (import.meta.env.VITE_PUBLIC_DOMAIN || "regaleriashop.com") + path;
}

export function localRoute(path: string) {
  const url = new URL(path, location.origin);
  if (new URLSearchParams(location.search).get("preview") === "public") url.searchParams.set("preview", "public");
  return url;
}
