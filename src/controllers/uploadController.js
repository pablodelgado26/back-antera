import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";

const rootDir = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
export const uploadsDir = path.join(rootDir, "uploads");

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

// Confere os magic bytes: não confia só no mimetype declarado.
function sniffImage(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buffer.length > 12 && buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP") return "webp";
  if (buffer.length > 6 && ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString())) return "gif";
  return null;
}

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED[file.mimetype]) {
      return cb(Object.assign(new Error("Envie uma imagem JPG, PNG, WebP ou GIF."), { status: 400 }));
    }
    return cb(null, true);
  },
}).single("image");

export async function uploadImage(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: "Nenhuma imagem enviada." });
    }
    const extension = sniffImage(req.file.buffer);
    if (!extension || ALLOWED[req.file.mimetype] !== extension) {
      return res.status(400).json({ success: false, error: "O arquivo enviado não é uma imagem válida." });
    }
    await mkdir(uploadsDir, { recursive: true });
    const filename = `${Date.now()}-${req.userId}-${randomBytes(8).toString("hex")}.${extension}`;
    await writeFile(path.join(uploadsDir, filename), req.file.buffer);
    const url = `${req.protocol}://${req.get("host")}/uploads/${filename}`;
    return res.status(201).json({ success: true, data: { url, filename } });
  } catch (error) {
    console.error("Erro no upload de imagem:", error);
    return res.status(500).json({ success: false, error: "Não foi possível enviar a imagem." });
  }
}

export function uploadErrorHandler(error, req, res, next) {
  if (error instanceof multer.MulterError) {
    const message = error.code === "LIMIT_FILE_SIZE"
      ? "A imagem precisa ter no máximo 5 MB."
      : "Não foi possível receber a imagem.";
    return res.status(400).json({ success: false, error: message });
  }
  if (error?.status === 400) {
    return res.status(400).json({ success: false, error: error.message });
  }
  return next(error);
}
