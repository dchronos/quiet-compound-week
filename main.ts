import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const botDir = process.env.MAKEFUN_BOT_DIR ?? "/bot";
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

await mkdir(outDir, { recursive: true });
await copyFile(
  path.join(botDir, "PREDICTED.json"),
  path.join(outDir, "PREDICTED.json"),
);
