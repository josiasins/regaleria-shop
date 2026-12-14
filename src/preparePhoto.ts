// Only catalog and storefront uploads pass through here, never business documents.
export async function preparePhoto(file: File): Promise<File> {
  if (file.size < 96 * 1024 || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap | undefined;
  const canvas = document.createElement("canvas");
  try {
    // Avoid flattening animated WebP and APNG files.
    if (file.type !== "image/jpeg") {
      const header = new TextDecoder("latin1").decode(await file.slice(0, 65536).arrayBuffer());
      if (header.includes("acTL") || header.includes("ANIM")) return file;
    }
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.type === "image/webp") return file;
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encode = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.87));
    let result = await encode("image/webp");
    // Some browsers silently return PNG for unsupported encoders.
    if (result?.type !== "image/webp" && file.type === "image/jpeg") result = await encode("image/jpeg");
    if (!result || !result.size || result.size >= file.size * 0.95) return file;
    const extension = result.type === "image/webp" ? "webp" : result.type === "image/jpeg" ? "jpg" : "png";
    return new File([result], file.name.replace(/\.[^.]+$/, "") + "." + extension, { type: result.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
  }
}
