import { expect, it, vi } from "vitest";
import { categoryFeatures, homeFeatures } from "./ShopShowcase";
import { createDefaultStorefrontSettings } from "./storefront";
import type { Product } from "./types";

function product(id: string, price: number, stock = 1, category = "Bazar"): Product {
  return {
    id,
    name: `Producto ${id}`,
    category,
    supplier: "Proveedor",
    description: "Regalo para deco",
    publishable: true,
    imageUrl: id,
    variants: [{
      id: `variant-${id}`,
      name: "Único",
      sku: id,
      barcode: id,
      stock,
      lowStockAt: 1,
      cost: 10,
      price
    }],
    syncStatus: "sincronizado"
  };
}

it("shows up to three distinct available photos with working product actions", () => {
  const open = vi.fn();
  const picks = categoryFeatures([
    product("empty", 100, 0), {...product("private", 100), publishable:false},
    product("a", 100), {...product("dup", 100), imageUrl:"a"},
    product("b", 200), product("c", 300), product("d", 400)
  ], open);
  expect(picks.map(p => p.image)).toEqual(["a","b","c"]);
  picks[1].open();
  expect(open).toHaveBeenCalledWith("b");
});

it("keeps the lifestyle photo first and fills repeated slots from the catalog", () => {
  const products = [product("a", 100), product("b", 200)];
  const settings = createDefaultStorefrontSettings(products);
  settings.lifestyle.visible = true;
  settings.lifestyle.imageUrl = settings.hero.imageUrl = settings.hero.promoImageUrl = "cover";
  const picks = homeFeatures(settings, products, vi.fn(), vi.fn());
  expect(picks.map(p => p.image)).toEqual(["cover","a","b"]);
});
