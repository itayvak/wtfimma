// Profile pictures, shared by the browser and the API. The browser shrinks
// pictures before uploading, so each one takes a few KB.

/** Width and height of a stored picture, in pixels. Sharp up to 4x on the largest avatar shown. */
export const AVATAR_SIZE = 128;
/** The most a stored picture may take. A 128px WebP is usually 3–8 KB. */
export const AVATAR_MAX_BYTES = 32 * 1024;

const QUALITY = 0.85;

/** The type of a WebP or JPEG picture from its first bytes, or null for anything else. */
export function avatarType(bytes: Uint8Array): "image/webp" | "image/jpeg" | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** Separators become spaces so "john.doe" gets the initials "JD". */
export const avatarName = (username: string) => username.replace(/[._-]+/g, " ");

/**
 * Browser-only. Crops a picture to its center square and shrinks it to
 * AVATAR_SIZE, as base64. WebP where the browser can make it (Safari can't),
 * otherwise JPEG.
 */
export async function shrinkAvatar(file: File): Promise<string> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn't read this picture. Try a JPEG, PNG or WebP.");
  }
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";

  const draw = (background?: string) => {
    ctx.clearRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    }
    ctx.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
  };
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));

  draw();
  let blob = await encode("image/webp");
  // Browsers that can't make WebP silently make a PNG instead.
  if (blob?.type !== "image/webp") {
    draw("#fff"); // JPEG has no transparency, which would turn black
    blob = await encode("image/jpeg");
  }
  image.close();
  if (!blob) throw new Error("Couldn't process this picture.");

  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
