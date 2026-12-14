import sharp from "sharp";

sharp.cache(false);
sharp.concurrency(1);
const limit = 15 * 1024 * 1024;
const tooBig = () => Object.assign(new Error("La imagen supera el límite de tamaño."), { statusCode: 413 });

export async function readImage(response) {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw tooBig();
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > limit) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

function decode(bytes) {
  return sharp(bytes, { failOn: "warning", limitInputPixels: 25_000_000, sequentialRead: true });
}

export async function compressGenerated(bytes) {
  const webp = await decode(bytes).webp({ quality: 88, effort: 3 }).toBuffer();
  return webp.length < bytes.length ? { bytes: webp, format: "webp" } : { bytes, format: "png" };
}

export async function makeVariants(original, source, upload) {
  const info = await decode(original).metadata().catch(error => {
    if (/pixel limit/i.test(error.message)) throw tooBig();
    throw Object.assign(new Error("No se pudo interpretar la imagen."), { statusCode: 400 });
  });
  const width = info.autoOrient?.width ?? info.width;
  const height = info.autoOrient?.height ?? info.height;
  if (!width || !height || Math.max(width, height) > 16383) throw tooBig();
  const variants = [];
  // Keep one full-size candidate, reusing a compact original whenever possible.
  const largest = Math.min(width, 1920);
  const sizes = [320, 640, 1280].filter(w => w < largest * 0.85);
  sizes.push(largest);
  for (const w of sizes) {
    const full = w === width;
    if (!(full && info.format === "webp")) {
      const bytes = await decode(original).rotate().resize({ width: w, withoutEnlargement: true })
        .webp({ quality: w <= 640 ? 80 : 84, effort: 3 }).toBuffer();
      if (bytes.length < original.length || (w === largest && !full)) {
        variants.push(await upload(bytes, w));
        continue;
      }
    }
    if (full) variants.push({ width, bytes: original.length, url: String(source) });
  }
  return variants;
}
