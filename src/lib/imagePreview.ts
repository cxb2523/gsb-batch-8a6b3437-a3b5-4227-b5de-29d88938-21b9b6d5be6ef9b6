// Client-side image transport for the file preview panel.
//
// The server identifies images from content and serves the bytes as a sequence
// of bounded chunks (each request is clamped to `meta.chunkBudget`, 1 MiB by
// default). This module reassembles the chunks into a single Blob; the preview
// component owns the object-URL lifecycle and aborts/cancels on switch/close.

export interface ImageMeta {
  path: string;
  isImage: true;
  kind: string;
  format: string;
  mime: string;
  width: number | null;
  height: number | null;
  animated?: boolean;
  size: number;
  magic: string;
  headBudget: number;
  chunkBudget: number;
}

export interface NonImageInspection {
  path: string;
  isImage: false;
  size: number;
  magic: string;
  binary: boolean;
  headBudget: number;
}

export type FileInspection = ImageMeta | NonImageInspection;

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`;
}

export class PreviewAbortedError extends Error {
  constructor() {
    super("Preview load aborted");
    this.name = "AbortError";
  }
}

export interface LoadImageBlobOptions {
  projectId: string;
  path: string;
  connectionId?: number;
  meta: ImageMeta;
  signal?: AbortSignal;
  onProgress?: (received: number, total: number) => void;
}

/**
 * Download an image in budgeted chunks and assemble a Blob. Every HTTP request
 * asks for at most `meta.chunkBudget` bytes; the server clamps anyway. Throws
 * AbortError when `signal` aborts so callers can distinguish cancellation
 * from real failures.
 */
export async function loadImageBlob(
  options: LoadImageBlobOptions,
): Promise<Blob> {
  const { projectId, path, connectionId, meta, signal, onProgress } = options;
  const budget =
    Number.isFinite(meta.chunkBudget) && meta.chunkBudget > 0
      ? meta.chunkBudget
      : 1024 * 1024;

  const parts: ArrayBuffer[] = [];
  let offset = 0;

  while (offset < meta.size) {
    if (signal?.aborted) throw new PreviewAbortedError();
    const limit = Math.min(budget, meta.size - offset);
    const params = new URLSearchParams({
      path,
      offset: String(offset),
      limit: String(limit),
    });
    if (typeof connectionId === "number") {
      params.set("connectionId", String(connectionId));
    }

    const res = await fetch(
      `/api/projects/${encodeURIComponent(projectId)}/files/image?${params.toString()}`,
      { signal },
    );
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        if (body?.error) detail = String(body.error);
      } catch {
        // non-JSON error body; keep the status detail
      }
      throw new Error(`图片数据读取失败：${detail}`);
    }

    const chunk = await res.arrayBuffer();
    if (signal?.aborted) throw new PreviewAbortedError();

    parts.push(chunk);
    offset += chunk.byteLength;
    onProgress?.(Math.min(offset, meta.size), meta.size);

    // Defensive: a zero-length chunk means the server has no more bytes.
    if (chunk.byteLength === 0) break;
  }

  return new Blob(parts, { type: meta.mime || "application/octet-stream" });
}
