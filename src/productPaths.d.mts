import type { Product } from "./types";
export function uniqueSlug(product: Product): string;
export function baseSlug(product: Product): string;
export function assignPaths(items: Product[], previous?: Record<string,string>): Record<string,string>;
