import type { PurchaseLine, PurchaseReceiptDraftInput } from "./types";

const amountFormatter = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

export function formatPurchaseAmount(value: number) {
  return amountFormatter.format(value);
}

export function formatPurchaseMoney(value: number) {
  return `$ ${formatPurchaseAmount(value)}`;
}

export function parsePurchaseAmount(value: string) {
  const digits = value.trim().replace(/^\$\s*/, "").replace(/\./g, "");
  return digits === "," ? 0 : Number(digits.replace(",", "."));
}

export function roundPurchaseMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function changePurchaseLineDiscount(line: PurchaseLine, discountAmount: number): PurchaseLine {
  const gross = roundPurchaseMoney(line.subtotal + (line.discountAmount ?? 0));
  const subtotal = roundPurchaseMoney(gross - discountAmount);
  const netSubtotal = roundPurchaseMoney(subtotal / (1 + (line.vatRate ?? 0) / 100));
  return { ...line, discountAmount: discountAmount || undefined, subtotal, netSubtotal, vatSubtotal: roundPurchaseMoney(subtotal - netSubtotal) };
}

export function calculatePurchaseTotals({ lines, shippingCost, discountAmount = 0, totalAdjustment = 0 }: Pick<PurchaseReceiptDraftInput, "lines" | "shippingCost" | "discountAmount" | "totalAdjustment">) {
  const merchandise = roundPurchaseMoney(lines.reduce((sum, line) => sum + line.subtotal, 0));
  const merchandiseNet = roundPurchaseMoney(lines.reduce((sum, line) => sum + (line.netSubtotal ?? line.subtotal), 0));
  const beforeAdjustment = roundPurchaseMoney(merchandise - discountAmount + shippingCost);
  const total = roundPurchaseMoney(beforeAdjustment + totalAdjustment);
  // Apply the invoice-wide change using the existing mix of VAT rates.
  const adjustedMerchandise = roundPurchaseMoney(total - shippingCost);
  const netRatio = merchandise > 0 ? merchandiseNet / merchandise : 1;
  const netTotal = roundPurchaseMoney(adjustedMerchandise * netRatio + shippingCost);
  const valid = [shippingCost, discountAmount, totalAdjustment, total, netTotal].every(Number.isFinite)
    && shippingCost >= 0 && discountAmount >= 0 && discountAmount <= merchandise && total >= shippingCost
    && lines.every((line) => Number.isFinite(line.subtotal) && line.subtotal >= 0 && (line.discountAmount ?? 0) >= 0);
  return { beforeAdjustment, total, netTotal, vatTotal: roundPurchaseMoney(total - netTotal), valid };
}
