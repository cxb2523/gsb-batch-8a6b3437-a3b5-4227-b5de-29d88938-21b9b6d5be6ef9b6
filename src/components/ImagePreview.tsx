import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import {
  formatByteSize,
  loadImageBlob,
  type ImageMeta,
} from "@/lib/imagePreview";

interface ImagePreviewProps {
  projectId: string;
  path: string;
  connectionId?: number;
  meta: ImageMeta;
}

type LoadStatus = "loading" | "ready" | "error";

// Transparent-image checkerboard so alpha channels are visible.
const CHECKER_STYLE: React.CSSProperties = {
  backgroundColor: "#0a0a0a",
  backgroundImage:
    "linear-gradient(45deg, #1c1c1c 25%, transparent 25%)," +
    "linear-gradient(-45deg, #1c1c1c 25%, transparent 25%)," +
    "linear-gradient(45deg, transparent 75%, #1c1c1c 75%)," +
    "linear-gradient(-45deg, transparent 75%, #1c1c1c 75%)",
  backgroundSize: "18px 18px",
  backgroundPosition: "0 0, 0 9px, 9px -9px, -9px 0",
};

export default function ImagePreview({
  projectId,
  path,
  connectionId,
  meta,
}: ImagePreviewProps) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [url, setUrl] = useState<string | null>(null);
  const [received, setReceived] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    let cancelled = false;

    setStatus("loading");
    setError(null);
    setUrl(null);
    urlRef.current = null;
    setReceived(0);

    (async () => {
      try {
        const blob = await loadImageBlob({
          projectId,
          path,
          connectionId,
          meta,
          signal: controller.signal,
          onProgress: (r) => {
            if (!cancelled) setReceived(r);
          },
        });
        if (cancelled || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        urlRef.current = objectUrl;
        setUrl(objectUrl);
        setStatus("ready");
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "AbortError") return;
        setError(err instanceof Error ? err.message : "图片加载失败");
        setStatus("error");
      }
    })();

    // Switching file, closing the panel or unmounting aborts the chunk
    // downloads and revokes the blob URL so the browser releases the image
    // and its decoded resources promptly.
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      urlRef.current = null;
    };
  }, [projectId, path, connectionId, meta, retryNonce]);

  const pct = meta.size > 0 ? Math.min(100, Math.round((received / meta.size) * 100)) : 0;

  return (
    <div data-testid="image-preview" className="flex h-full min-h-0 flex-col bg-neutral-950">
      {/* Stage */}
      <div data-testid="image-preview-stage" className="relative min-h-0 flex-1 overflow-auto" style={CHECKER_STYLE}>
        {status === "loading" && (
          <div className="flex h-full min-h-[16rem] flex-col items-center justify-center gap-3 p-6 text-neutral-400">
            <LoaderCircle size={22} className="animate-spin text-sky-400" />
            <p className="text-xs">正在按 {meta.chunkBudget ? formatByteSize(meta.chunkBudget) : "1 MB"} 预算分块读取图片…</p>
            <div className="h-1.5 w-56 overflow-hidden rounded-full bg-neutral-800">
              <div
                className="h-full rounded-full bg-sky-500 transition-[width] duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="font-mono text-[10px] text-neutral-500">
              {formatByteSize(received)} / {formatByteSize(meta.size)} · {pct}%
            </p>
          </div>
        )}

        {status === "error" && (
          <div className="flex h-full min-h-[16rem] items-center justify-center p-6">
            <div className="w-full max-w-sm rounded-xl border border-red-500/25 bg-red-500/10 p-5 text-center">
              <TriangleAlert size={22} className="mx-auto mb-2 text-red-300" />
              <p className="text-xs font-medium text-red-200">图片加载失败</p>
              <p className="mt-1 break-words font-mono text-[10px] text-red-200/70">{error}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-red-400/30 bg-red-500/15 px-3 py-1.5 text-[11px] text-red-100 transition-colors hover:bg-red-500/25 cursor-pointer"
              >
                <RefreshCw size={12} />
                重试
              </button>
            </div>
          </div>
        )}

        {status === "ready" && url && (
          <img
            data-testid="image-preview-img"
            src={url}
            alt={path}
            draggable={false}
            className="m-auto block max-h-full max-w-full rounded-sm shadow-[0_8px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/10"
          />
        )}
      </div>

      {/* Metadata strip: format + pixel dimensions + byte size */}
      <div
        data-testid="image-meta-strip"
        className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-800 bg-neutral-900/90 px-3 py-2 text-[11px] text-neutral-400"
      >
        <span className="inline-flex items-center gap-1.5">
          <ImageIcon size={13} className="text-sky-400" />
          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-semibold tracking-wide text-sky-300">
            {meta.format}
          </span>
        </span>
        <span className="font-mono">
          {meta.width ?? "?"} × {meta.height ?? "?"} px
        </span>
        <span className="font-mono" title={`${meta.size} bytes`}>
          {formatByteSize(meta.size)}
          <span className="ml-1 text-neutral-600">({meta.size.toLocaleString()} B)</span>
        </span>
        {meta.animated && (
          <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-medium text-fuchsia-300">
            动画
          </span>
        )}
        {status === "loading" && (
          <span className="ml-auto font-mono text-[10px] text-neutral-500">{pct}%</span>
        )}
      </div>
    </div>
  );
}
