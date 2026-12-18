import type { Product } from "./types";

export function productLink(product: Product) {
  const slug = (product.slug || product.name).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-|-$/g, "") || "regalo";
  return "/?producto=" + slug + "~" + encodeURIComponent(product.id);
}

export function currentProductId() {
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
