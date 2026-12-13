import { copyFile, mkdir } from "node:fs/promises";

const output = new URL("../public/fashion/vision/wasm/", import.meta.url);
const input = new URL(
  "../node_modules/@mediapipe/tasks-vision/wasm/",
  import.meta.url,
);
await mkdir(output, { recursive: true });
await Promise.all(
  ["js", "wasm"].map((extension) => {
    const file = `vision_wasm_internal.${extension}`;
    return copyFile(new URL(file, input), new URL(file, output));
  }),
);
