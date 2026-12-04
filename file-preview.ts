import { readFileSync, statSync } from "node:fs";

export type FilePreview =
  | { path: string; hostId?: string | null; kind: "text"; preview: string }
  | { path: string; hostId?: string | null; kind: "image"; url: string };

const MAX_TEXT_BYTES = 2_000_000;
const MAX_IMAGE_BYTES = 250_000;

function imageMime(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a") return "image/gif";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export function readFilePreview(path: string, diff?: string, maxImageBytes = MAX_IMAGE_BYTES): FilePreview {
  const fallback = (message: string): FilePreview => ({ path, kind: "text", preview: message });
  try {
    const size = statSync(path).size;
    if (size > MAX_TEXT_BYTES) return fallback(diff?.slice(0, 2500) || "File is too large to preview here. Use Open to inspect it.");
    const bytes = readFileSync(path);
    const mime = imageMime(bytes);
    if (mime) {
      if (bytes.length > maxImageBytes) return fallback("Image is too large to preview here. Use Open to inspect it.");
      return { path, kind: "image", url: `data:${mime};base64,${bytes.toString("base64")}` };
    }
    const text = bytes.toString("utf8");
    // Treat unknown binary files as attachments, not as corrupted source text.
    if (bytes.includes(0) || (text.match(/\uFFFD/g)?.length ?? 0) > 3) {
      return fallback("Binary file. Use Open to inspect it.");
    }
    const lines = text.split("\n");
    const head = lines.slice(0, 40).join("\n").slice(0, 2500);
    return fallback(head + (lines.length > 40 || text.length > 2500 ? "\n…" : ""));
  } catch {
    return fallback((diff ?? "File not readable from here. Use Open to inspect it.").slice(0, 2500));
  }
}
