import { FileWarning } from "lucide-react";
import { formatByteSize } from "@/lib/imagePreview";

interface BinaryFileNoticeProps {
  path: string;
  size: number;
  magic?: string;
}

/**
 * Explicit, non-garbled fallback for binary files that are not recognized
 * images. The preview panel never feeds such bytes to the text editor.
 */
export default function BinaryFileNotice({ path, size, magic }: BinaryFileNoticeProps) {
  const name = path.split("/").pop() || path;
  return (
    <div data-testid="binary-notice" className="flex h-full min-h-[16rem] items-center justify-center overflow-auto p-6">
      <div className="w-full max-w-md rounded-2xl border border-neutral-800 bg-neutral-900/70 p-6 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
          <FileWarning size={28} strokeWidth={1.6} />
        </div>
        <h3 className="text-sm font-semibold text-neutral-100">
          无法预览：非图片二进制文件
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-neutral-400">
          已按文件内容（文件头）识别，<span className="font-mono text-neutral-300">{name}</span>{" "}
          不是受支持的图片格式（PNG / JPEG / GIF / WebP / BMP / ICO / SVG / AVIF）。
          二进制数据不会被当作文本逐行渲染。
        </p>
        <dl className="mt-4 space-y-1.5 rounded-lg border border-neutral-800 bg-neutral-950/60 p-3 text-left font-mono text-[11px] text-neutral-400">
          <div className="flex items-center justify-between gap-4">
            <dt className="shrink-0 text-neutral-600">路径</dt>
            <dd className="truncate" title={path}>{path}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="shrink-0 text-neutral-600">大小</dt>
            <dd>
              {formatByteSize(size)}
              <span className="ml-1 text-neutral-600">({size.toLocaleString()} bytes)</span>
            </dd>
          </div>
          {magic && (
            <div className="flex items-center justify-between gap-4">
              <dt className="shrink-0 text-neutral-600">文件头</dt>
              <dd className="tracking-wider text-amber-200/80">{magic}</dd>
            </div>
          )}
        </dl>
      </div>
    </div>
  );
}
