import { Router, type Request } from "express";
import { readdir, readFile, writeFile, stat, mkdir, rm, rename as fsRename, open as fsOpen } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join, relative, resolve, sep } from "node:path";
import { Client } from "ssh2";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { runSSHCommand } from "../lib/ssh.js";
import {
  inspectImageBuffer,
  containsNulByte,
  IMAGE_META_HEAD_BUDGET,
  IMAGE_CHUNK_BUDGET,
  IMAGE_MAX_CHUNK_BYTES,
} from "../lib/image-inspect.js";

const LOCAL_USER_ID = "local-user";
const MAX_FILE_SIZE = 512 * 1024; // 512KB — text editor read ceiling
const router = Router();

type FileEntry = {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtime: string;
};

type SSHConnectionConfig = {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: "password" | "key";
  password?: string;
  privateKey?: string;
};

async function loadProject(projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId: LOCAL_USER_ID },
    select: { id: true, name: true, directory: true },
  });
  if (!project) throw new Error("Project not found");
  return project;
}

async function loadConnection(connectionId: number): Promise<SSHConnectionConfig> {
  const row = await prisma.connection.findFirst({
    where: { id: connectionId, userId: LOCAL_USER_ID },
    select: {
      id: true, name: true, host: true, port: true, username: true,
      authType: true, passwordEncrypted: true, privateKeyEncrypted: true,
    },
  });
  if (!row) throw new Error("Connection not found");

  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) throw new Error("ENCRYPTION_SECRET not set");

  const conn: SSHConnectionConfig = {
    id: row.id, name: row.name, host: row.host, port: row.port,
    username: row.username, authType: row.authType as "password" | "key",
  };
  if (row.passwordEncrypted) conn.password = decrypt(row.passwordEncrypted, secret);
  if (row.privateKeyEncrypted) conn.privateKey = decrypt(row.privateKeyEncrypted, secret);
  return conn;
}

function resolvePath(baseDir: string, requestedPath: string): string {
  const resolved = resolve(baseDir, requestedPath);
  if (!resolved.startsWith(baseDir)) throw new Error("Path traversal not allowed");
  return resolved;
}

// Clients may send project-relative paths, absolute host paths, or file:// URLs
// (agent file chips/diffs are absolute). Remote reads build `baseDir + "/" + path`,
// which doubles an absolute path; normalize to a base-relative path so local
// (resolvePath) and remote (SFTP) agree.
function requestedRelPath(baseDir: string, raw: string): string {
  let p = (raw ?? "").trim();
  if (p.startsWith("file://")) p = decodeURIComponent(p.slice("file://".length));
  const base = baseDir.replace(/\/+$/, "");
  if (p === base) return "";
  if (p.startsWith(`${base}/`)) p = p.slice(base.length + 1);
  return p.replace(/^\.\//, "");
}

const SEARCH_IGNORE_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".cache",
  ".venv", "venv", "__pycache__", "vendor", "target",
]);
const SEARCH_MAX_RESULTS = 500;

function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// Recursively walk the local tree collecting entries whose relative path matches
// the (already lowercased) query. Skips heavy vendored dirs and caps results.
async function searchLocal(baseDir: string, query: string): Promise<FileEntry[]> {
  const results: FileEntry[] = [];
  const walk = async (dir: string, rel: string): Promise<void> => {
    if (results.length >= SEARCH_MAX_RESULTS) return;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (results.length >= SEARCH_MAX_RESULTS) return;
      const relPath = rel ? `${rel}/${item.name}` : item.name;
      const isDir = item.isDirectory();
      if (relPath.toLowerCase().includes(query)) {
        results.push({ name: item.name, path: relPath, isDir, size: 0, mtime: "" });
      }
      if (isDir && !SEARCH_IGNORE_DIRS.has(item.name)) {
        await walk(join(dir, item.name), relPath);
      }
    }
  };
  await walk(baseDir, "");
  return results;
}

async function isBinaryFile(filePath: string): Promise<boolean> {
  try {
    const handle = await readFile(filePath);
    const chunk = handle.subarray(0, 8192);
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] === 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function runSFTP<T>(
  connection: SSHConnectionConfig,
  fn: (sftp: import("ssh2").SFTPWrapper) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let settled = false;

    const done = (err: Error | null, result?: T) => {
      if (settled) return;
      settled = true;
      conn.end();
      if (err) reject(err);
      else resolve(result as T);
    };

    conn.on("ready", () => {
      conn.sftp((err, sftp) => {
        if (err) return done(err);
        fn(sftp)
          .then((result) => done(null, result))
          .catch((e) => done(e instanceof Error ? e : new Error(String(e))));
      });
    });

    conn.on("error", (err) => done(err));

    const config: Record<string, unknown> = {
      host: connection.host,
      port: connection.port || 22,
      username: connection.username,
      readyTimeout: 15000,
      keepaliveInterval: 30000,
    };
    if (connection.authType === "key" && connection.privateKey) {
      config.privateKey = connection.privateKey;
    } else {
      config.password = connection.password;
    }
    conn.connect(config);
  });
}

// GET /api/projects/:id/files?path=...&connectionId=...
router.get("/:id/files", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const relativePath = (req.query.path as string) || "";
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;
    const baseDir = project.directory;

    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    if (connectionId) {
      // Remote via SFTP
      const connection = await loadConnection(connectionId);
      const remotePath = relativePath ? `${baseDir}/${relativePath}` : baseDir;

      const entries = await runSFTP(connection, (sftp) =>
        new Promise<FileEntry[]>((resolveEntries, rejectEntries) => {
          sftp.readdir(remotePath, (err, list) => {
            if (err) return rejectEntries(err);
            const entries: FileEntry[] = (list || [])
              .map((item) => ({
                name: item.filename,
                path: relativePath ? `${relativePath}/${item.filename}` : item.filename,
                isDir: (item.attrs.mode & 0o170000) === 0o040000,
                size: item.attrs.size,
                mtime: new Date(item.attrs.mtime * 1000).toISOString(),
              }))
              .sort((a, b) => {
                if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
                return a.name.localeCompare(b.name);
              });
            resolveEntries(entries);
          });
        }),
      );

      res.json({ path: relativePath, entries });
    } else {
      // Local filesystem
      const fullPath = resolvePath(baseDir, relativePath);
      const dirStat = await stat(fullPath);
      if (!dirStat.isDirectory()) {
        res.status(400).json({ error: "Not a directory" });
        return;
      }

      const items = await readdir(fullPath, { withFileTypes: true });
      const entries: FileEntry[] = [];

      for (const item of items) {
        try {
          const itemPath = join(fullPath, item.name);
          const itemStat = await stat(itemPath);
          entries.push({
            name: item.name,
            path: relativePath ? `${relativePath}/${item.name}` : item.name,
            isDir: item.isDirectory(),
            size: itemStat.size,
            mtime: itemStat.mtime.toISOString(),
          });
        } catch {
          // skip inaccessible entries
        }
      }

      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      res.json({ path: relativePath, entries });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list files";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] List failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// GET /api/projects/:id/files/read?path=...&connectionId=...
router.get("/:id/files/read", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const rawPath = (req.query.path as string)?.trim();
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;

    if (!rawPath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }

    const baseDir = project.directory;
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const relativePath = requestedRelPath(baseDir, rawPath);
    if (!relativePath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      const remotePath = `${baseDir}/${relativePath}`;

      const content = await runSFTP(connection, (sftp) =>
        new Promise<string>((resolveContent, rejectContent) => {
          const chunks: Buffer[] = [];
          const stream = sftp.createReadStream(remotePath, { highWaterMark: MAX_FILE_SIZE });

          stream.on("data", (chunk: Buffer) => {
            chunks.push(chunk);
            const totalSize = chunks.reduce((sum, c) => sum + c.length, 0);
            if (totalSize > MAX_FILE_SIZE) {
              stream.destroy();
              rejectContent(new Error("File too large"));
            }
          });

          stream.on("end", () => {
            const buf = Buffer.concat(chunks);
            // Check for binary
            const checkLen = Math.min(buf.length, 8192);
            for (let i = 0; i < checkLen; i++) {
              if (buf[i] === 0) {
                rejectContent(new Error("Binary file"));
                return;
              }
            }
            resolveContent(buf.toString("utf8"));
          });

          stream.on("error", (err: Error) => rejectContent(err));
        }),
      );

      res.json({ path: relativePath, content });
    } else {
      const fullPath = resolvePath(baseDir, relativePath);
      const fileStat = await stat(fullPath);

      if (fileStat.isDirectory()) {
        res.status(400).json({ error: "Cannot read a directory" });
        return;
      }
      if (fileStat.size > MAX_FILE_SIZE) {
        res.status(400).json({ error: "File too large" });
        return;
      }
      if (await isBinaryFile(fullPath)) {
        res.status(400).json({ error: "Binary file" });
        return;
      }

      const content = await readFile(fullPath, "utf8");
      res.json({ path: relativePath, content });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read file";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Read failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// --- Content-based image preview ------------------------------------------
//
// The text `/read` route keeps its 512KB ceiling and NUL-byte rejection for
// the code editor. Image preview uses two purpose-built routes:
//   * GET /files/image-meta — reads only a bounded head (IMAGE_META_HEAD_BUDGET)
//     and identifies the format + pixel dimensions from content magic bytes,
//     via the SAME shared parser on local and SFTP paths.
//   * GET /files/image — returns one bounded chunk (offset/limit or Range),
//     clamped to IMAGE_MAX_CHUNK_BYTES, so a multi-MB image is transferred as
//     a sequence of explicitly budgeted reads instead of one huge buffer.

type ResolvedFileTarget = {
  projectId: string;
  baseDir: string;
  relativePath: string;
  connection: SSHConnectionConfig | null;
};

async function resolveFileTarget(
  req: Request,
): Promise<ResolvedFileTarget | { error: string; status: number }> {
  const project = await loadProject(String(req.params.id));
  const rawPath = String(req.query.path ?? "").trim();
  if (!rawPath) return { error: "File path is required", status: 400 };
  const baseDir = project.directory;
  if (!baseDir) return { error: "Project directory not configured", status: 400 };
  const relativePath = requestedRelPath(baseDir, rawPath);
  if (!relativePath) return { error: "File path is required", status: 400 };
  const connectionIdParam = req.query.connectionId as string | undefined;
  const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;
  const connection = connectionId ? await loadConnection(connectionId) : null;
  return { projectId: project.id, baseDir, relativePath, connection };
}

function targetIsError(
  t: ResolvedFileTarget | { error: string; status: number },
): t is { error: string; status: number } {
  return "error" in t;
}

/** Read at most `budget` leading bytes of a local file plus its total size. */
async function readLocalHead(
  fullPath: string,
  budget: number,
): Promise<{ size: number; head: Buffer }> {
  const fileStat = await stat(fullPath);
  if (fileStat.isDirectory()) throw new Error("Cannot read a directory");
  const length = Math.min(budget, fileStat.size);
  if (length === 0) return { size: fileStat.size, head: Buffer.alloc(0) };
  const handle = await fsOpen(fullPath, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, 0);
    return { size: fileStat.size, head: buf.subarray(0, bytesRead) };
  } finally {
    await handle.close();
  }
}

/** Read at most `budget` leading bytes of a remote file over SFTP. */
function readRemoteHead(
  connection: SSHConnectionConfig,
  remotePath: string,
  budget: number,
): Promise<{ size: number; head: Buffer }> {
  return runSFTP(connection, (sftp) =>
    new Promise<{ size: number; head: Buffer }>((resolve, reject) => {
      sftp.stat(remotePath, (statErr, attrs) => {
        if (statErr) {
          reject(statErr);
          return;
        }
        const size = attrs.size;
        const length = Math.min(budget, size);
        if (length === 0) {
          resolve({ size, head: Buffer.alloc(0) });
          return;
        }
        const chunks: Buffer[] = [];
        let received = 0;
        const stream = sftp.createReadStream(remotePath, {
          start: 0,
          end: length - 1,
          highWaterMark: 64 * 1024,
        });
        stream.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (received > budget) {
            stream.destroy();
            reject(new Error("Image head read exceeded its byte budget"));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => resolve({ size, head: Buffer.concat(chunks) }));
        stream.on("error", (err: Error) => reject(err));
      });
    }),
  );
}

/** Read one bounded byte range from a local file. */
async function readLocalRange(
  fullPath: string,
  offset: number,
  length: number,
): Promise<Buffer> {
  const handle = await fsOpen(fullPath, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Read one bounded byte range from a remote file over SFTP. */
function readRemoteRange(
  connection: SSHConnectionConfig,
  remotePath: string,
  offset: number,
  length: number,
): Promise<Buffer> {
  return runSFTP(connection, (sftp) =>
    new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const stream = sftp.createReadStream(remotePath, {
        start: offset,
        end: offset + length - 1,
        highWaterMark: 128 * 1024,
      });
      stream.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > length) {
          stream.destroy();
          reject(new Error("Image chunk exceeded its byte budget"));
          return;
        }
        chunks.push(chunk);
      });
      stream.on("end", () => resolve(Buffer.concat(chunks)));
      stream.on("error", (err: Error) => reject(err));
    }),
  );
}

function parseRangeHeader(header: string | undefined): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const start = match[1] ? Number.parseInt(match[1], 10) : 0;
  const end = match[2] ? Number.parseInt(match[2], 10) : Number.POSITIVE_INFINITY;
  if (!Number.isFinite(start) || start < 0) return null;
  return { start, end: Number.isFinite(end) ? end : Number.POSITIVE_INFINITY };
}

// GET /api/projects/:id/files/image-meta?path=...&connectionId=...
router.get("/:id/files/image-meta", async (req, res) => {
  try {
    const target = await resolveFileTarget(req);
    if (targetIsError(target)) {
      res.status(target.status).json({ error: target.error });
      return;
    }

    const remotePath = target.connection
      ? `${target.baseDir}/${target.relativePath}`
      : null;
    const { size, head } = target.connection
      ? await readRemoteHead(target.connection, remotePath as string, IMAGE_META_HEAD_BUDGET)
      : await readLocalHead(resolvePath(target.baseDir, target.relativePath), IMAGE_META_HEAD_BUDGET);

    const info = inspectImageBuffer(head);
    const magic = head.subarray(0, 8).toString("hex");

    if (info) {
      res.json({
        path: target.relativePath,
        isImage: true,
        kind: info.kind,
        format: info.format,
        mime: info.mime,
        width: info.width,
        height: info.height,
        animated: info.animated,
        size,
        magic,
        headBudget: IMAGE_META_HEAD_BUDGET,
        chunkBudget: IMAGE_CHUNK_BUDGET,
      });
      return;
    }

    // Not a recognized image: tell the client whether it is a NUL-containing
    // binary (explicit notice) or a text-like file (route to the editor).
    res.json({
      path: target.relativePath,
      isImage: false,
      size,
      magic,
      binary: containsNulByte(head),
      headBudget: IMAGE_META_HEAD_BUDGET,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to inspect file";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Image meta failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// GET /api/projects/:id/files/image?path=...&offset=0&limit=1048576
// Also honors an HTTP Range: bytes=start-end. Every response is bounded by
// IMAGE_MAX_CHUNK_BYTES regardless of the requested limit.
router.get("/:id/files/image", async (req, res) => {
  let target: ResolvedFileTarget | { error: string; status: number };
  try {
    target = await resolveFileTarget(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to resolve file";
    res.status(message === "Project not found" ? 404 : 500).json({ error: message });
    return;
  }
  if (targetIsError(target)) {
    res.status(target.status).json({ error: target.error });
    return;
  }

  try {
    // Total size first so range validation and Content-Range are exact.
    const remotePath = target.connection
      ? `${target.baseDir}/${target.relativePath}`
      : null;
    const size = target.connection
      ? await runSFTP(target.connection, (sftp) =>
          new Promise<number>((resolve, reject) => {
            sftp.stat(remotePath as string, (err, attrs) =>
              err ? reject(err) : resolve(attrs.size),
            );
          }),
        )
      : (await stat(resolvePath(target.baseDir, target.relativePath))).size;

    if (size === 0) {
      res.status(404).json({ error: "File is empty" });
      return;
    }

    const rangeHeader = Array.isArray(req.headers.range)
      ? req.headers.range[0]
      : req.headers.range;
    const range = parseRangeHeader(rangeHeader);
    let offset: number;
    let wantedEnd: number;
    let rangeRequest = false;
    if (range) {
      rangeRequest = true;
      offset = Math.min(range.start, size - 1);
      wantedEnd = Number.isFinite(range.end) ? range.end : size - 1;
    } else {
      const qOffset = Number.parseInt(String(req.query.offset ?? "0"), 10);
      const qLimit = Number.parseInt(String(req.query.limit ?? String(IMAGE_CHUNK_BUDGET)), 10);
      offset = Number.isFinite(qOffset) && qOffset > 0 ? qOffset : 0;
      const limit = Number.isFinite(qLimit) && qLimit > 0 ? Math.min(qLimit, IMAGE_MAX_CHUNK_BYTES) : IMAGE_CHUNK_BUDGET;
      wantedEnd = offset + limit - 1;
    }

    if (offset >= size) {
      res.setHeader("Content-Range", `bytes */${size}`);
      res.status(416).json({ error: "Range not satisfiable" });
      return;
    }

    const end = Math.min(wantedEnd, size - 1, offset + IMAGE_MAX_CHUNK_BYTES - 1);
    const length = end - offset + 1;

    const data = target.connection
      ? await readRemoteRange(target.connection, remotePath as string, offset, length)
      : await readLocalRange(resolvePath(target.baseDir, target.relativePath), offset, length);

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-File-Size", String(size));
    res.setHeader("X-Chunk-Offset", String(offset));
    res.setHeader("X-Chunk-Length", String(data.length));
    res.setHeader("X-Chunk-Budget", String(IMAGE_MAX_CHUNK_BYTES));
    if (rangeRequest) {
      res.setHeader("Content-Range", `bytes ${offset}-${offset + data.length - 1}/${size}`);
      res.status(206);
    } else {
      res.status(200);
    }
    res.setHeader("Content-Length", String(data.length));
    res.end(data);
  } catch (error) {
    // Client aborts (rapid switching / panel close) surface as stream errors;
    // the request is already dead, so do not try to send another response.
    if (req.aborted || res.writableEnded || res.headersSent) return;
    const message = error instanceof Error ? error.message : "Failed to read image chunk";
    logger.error("[Files] Image chunk failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// PUT /api/projects/:id/files/write
router.put("/:id/files/write", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const { path: rawPath, content } = req.body as { path?: string; content?: string };
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;

    if (!rawPath || typeof rawPath !== "string") {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    if (typeof content !== "string") {
      res.status(400).json({ error: "Content is required" });
      return;
    }
    if (content.length > MAX_FILE_SIZE) {
      res.status(400).json({ error: "Content too large" });
      return;
    }

    const baseDir = project.directory;
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const relativePath = requestedRelPath(baseDir, rawPath);
    if (!relativePath) {
      res.status(400).json({ error: "File path is required" });
      return;
    }

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      const remotePath = `${baseDir}/${relativePath}`;

      await runSFTP(connection, (sftp) =>
        new Promise<void>((resolveWrite, rejectWrite) => {
          const stream = sftp.createWriteStream(remotePath);
          stream.on("error", (err: Error) => rejectWrite(err));
          stream.on("close", () => resolveWrite());
          stream.end(Buffer.from(content, "utf8"));
        }),
      );

      res.json({ ok: true, path: relativePath });
    } else {
      const fullPath = resolvePath(baseDir, relativePath);
      await writeFile(fullPath, content, "utf8");
      res.json({ ok: true, path: relativePath });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to write file";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Write failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// GET /api/projects/:id/files/search?q=...&connectionId=...
// Walks the FULL tree (not just fetched folders) so matches in unopened
// subfolders are found.
router.get("/:id/files/search", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const rawQuery = ((req.query.q as string) || "").trim();
    const connectionIdParam = req.query.connectionId as string;
    const connectionId = connectionIdParam ? parseInt(connectionIdParam, 10) : null;
    const baseDir = project.directory;

    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    if (rawQuery.length < 2) {
      res.json({ query: rawQuery, entries: [] });
      return;
    }
    const query = rawQuery.toLowerCase();

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      // Prune heavy dirs, match names case-insensitively, emit paths relative to baseDir.
      const prune = [...SEARCH_IGNORE_DIRS]
        .map((d) => `-name ${quoteShellArg(d)}`)
        .join(" -o ");
      const cmd =
        `cd ${quoteShellArg(baseDir)} && ` +
        `find . \\( ${prune} \\) -prune -o -iname ${quoteShellArg(`*${rawQuery}*`)} -print 2>/dev/null | head -n ${SEARCH_MAX_RESULTS}`;

      const stdout = await runSSHCommand(connection, cmd, { timeoutMs: 20000 })
        .then((r) => r.stdout);

      const entries: FileEntry[] = stdout
        .split("\n")
        .map((l) => l.replace(/^\.\//, "").trim())
        .filter(Boolean)
        .map((path) => ({
          name: path.split("/").pop() || path,
          path,
          isDir: false, // find -print doesn't distinguish cheaply; tree resolves on open
          size: 0,
          mtime: "",
        }));

      res.json({ query: rawQuery, entries });
    } else {
      const entries = await searchLocal(baseDir, query);
      res.json({ query: rawQuery, entries });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    logger.error("[Files] Search failed", { error: message });
    res.status(500).json({ error: message });
  }
});

const execFileAsync = promisify(execFile);

// --- Mutations + gitignore -------------------------------------------------

// Remote/`..` paths bypass resolvePath's containment check, so reject them up
// front for every mutating route regardless of local/remote mode.
function assertSafeRelPath(relativePath: string): void {
  if (!relativePath || relativePath.split("/").includes("..")) {
    throw new Error("Path traversal not allowed");
  }
}

function remoteShell(
  connection: SSHConnectionConfig,
  command: string,
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return runSSHCommand(connection, command, { timeoutMs: 20000 });
}

async function remoteOrThrow(connection: SSHConnectionConfig, command: string): Promise<string> {
  const { stdout, stderr, code } = await remoteShell(connection, command);
  if (code !== 0) throw new Error((stderr || stdout || `Command failed (${code})`).trim());
  return stdout;
}

async function resolveConnection(req: { query: Record<string, unknown> }) {
  const param = req.query.connectionId as string;
  return param ? await loadConnection(parseInt(param, 10)) : null;
}

// GET /api/projects/:id/files/ignored?connectionId=...
// Paths excluded by .gitignore, relative to the project dir. Directories keep
// their trailing slash so the client can prefix-match whole subtrees.
router.get("/:id/files/ignored", async (req, res) => {
  const GIT_ARGS = ["ls-files", "-o", "-i", "--exclude-standard", "--directory"];
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const connection = await resolveConnection(req);
    let stdout = "";
    if (connection) {
      const r = await remoteShell(connection, `cd -- ${quoteShellArg(baseDir)} && git ${GIT_ARGS.map(quoteShellArg).join(" ")}`);
      stdout = r.stdout;
    } else {
      stdout = await execFileAsync("git", GIT_ARGS, { cwd: baseDir, maxBuffer: 8 * 1024 * 1024 })
        .then((r) => r.stdout)
        .catch(() => ""); // not a git repo, or git missing — nothing to dim
    }

    res.json({ ignored: stdout.split("\n").map((l) => l.trim()).filter(Boolean) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read gitignore";
    logger.error("[Files] Ignored failed", { error: message });
    res.status(500).json({ error: message });
  }
});

// POST /api/projects/:id/files/create  body: { path, isDir }
router.post("/:id/files/create", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    const { path: rawPath, isDir } = req.body as { path?: string; isDir?: boolean };
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    if (typeof rawPath !== "string") {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    const relativePath = rawPath.trim().replace(/\/+$/, "");
    assertSafeRelPath(relativePath);

    const connection = await resolveConnection(req);
    if (connection) {
      const target = `${baseDir}/${relativePath}`;
      const q = quoteShellArg(target);
      if (isDir) {
        await remoteOrThrow(connection, `mkdir -p -- ${q}`);
      } else {
        // 17 = already exists; report that instead of silently truncating.
        const r = await remoteShell(connection, `test -e ${q} && exit 17; mkdir -p -- "$(dirname -- ${q})" && : > ${q}`);
        if (r.code === 17) throw new Error("Already exists");
        if (r.code !== 0) throw new Error((r.stderr || "Failed to create file").trim());
      }
    } else {
      const fullPath = resolvePath(baseDir, relativePath);
      if (isDir) {
        await mkdir(fullPath, { recursive: true });
      } else {
        try {
          await writeFile(fullPath, "", { flag: "wx" });
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code === "EEXIST") throw new Error("Already exists");
          if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
            await mkdir(join(fullPath, ".."), { recursive: true });
            await writeFile(fullPath, "", { flag: "wx" });
          } else throw err;
        }
      }
    }

    res.json({ ok: true, path: relativePath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create";
    logger.error("[Files] Create failed", { error: message });
    res.status(message.includes("traversal") ? 400 : 500).json({ error: message });
  }
});

// POST /api/projects/:id/files/rename  body: { path, newPath }
router.post("/:id/files/rename", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    const { path: relativePath, newPath } = req.body as { path?: string; newPath?: string };
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    if (typeof relativePath !== "string" || typeof newPath !== "string" || !newPath.trim()) {
      res.status(400).json({ error: "Both paths are required" });
      return;
    }
    assertSafeRelPath(relativePath);
    assertSafeRelPath(newPath.trim());

    const connection = await resolveConnection(req);
    if (connection) {
      const q = quoteShellArg(`${baseDir}/${relativePath}`);
      const nq = quoteShellArg(`${baseDir}/${newPath.trim()}`);
      const r = await remoteShell(connection, `test -e ${nq} && exit 17; mv -- ${q} ${nq}`);
      if (r.code === 17) throw new Error("Already exists");
      if (r.code !== 0) throw new Error((r.stderr || "Failed to rename").trim());
    } else {
      const from = resolvePath(baseDir, relativePath);
      const to = resolvePath(baseDir, newPath.trim());
      try {
        await stat(to);
        throw new Error("Already exists");
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
      }
      await fsRename(from, to);
    }

    res.json({ ok: true, path: newPath.trim(), from: relativePath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to rename";
    logger.error("[Files] Rename failed", { error: message });
    res.status(message.includes("traversal") ? 400 : 500).json({ error: message });
  }
});

// DELETE /api/projects/:id/files?path=...&connectionId=...
router.delete("/:id/files", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const baseDir = project.directory;
    const relativePath = ((req.query.path as string) || "").trim();
    if (!baseDir) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }
    assertSafeRelPath(relativePath);

    const connection = await resolveConnection(req);
    if (connection) {
      await remoteOrThrow(connection, `rm -rf -- ${quoteShellArg(`${baseDir}/${relativePath}`)}`);
    } else {
      await rm(resolvePath(baseDir, relativePath), { recursive: true, force: true });
    }

    res.json({ ok: true, path: relativePath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete";
    logger.error("[Files] Delete failed", { error: message });
    res.status(message.includes("traversal") ? 400 : 500).json({ error: message });
  }
});

export default router;