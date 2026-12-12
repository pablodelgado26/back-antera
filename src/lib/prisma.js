import { PrismaClient } from "@prisma/client";

// Um único client para o processo inteiro (antes cada controller
// criava o seu, multiplicando conexões com o banco).
const prisma = globalThis.__reservaChatPrisma || new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__reservaChatPrisma = prisma;
}

export default prisma;
