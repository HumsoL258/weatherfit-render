import type { Category, Season } from "./weatherfit";

export type DetectedGarment = {
  image: string;
  color: string;
  category?: Category;
  seasons: Season[];
  warmth: number;
  isolated: boolean;
};

const assetPath = "/fashion/vision";
const colorPalette = [
  ["黑色", 27, 27, 29],
  ["白色", 241, 241, 238],
  ["灰色", 133, 134, 139],
  ["米色", 201, 187, 158],
  ["棕色", 109, 72, 55],
  ["蓝色", 66, 109, 158],
  ["藏蓝色", 37, 49, 77],
  ["绿色", 78, 115, 75],
  ["红色", 170, 53, 58],
  ["粉色", 212, 143, 151],
  ["紫色", 126, 86, 147],
  ["黄色", 207, 167, 69],
] as const;

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element;
}

async function readPhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    const scale = Math.min(
      1,
      640 / Math.max(photo.naturalWidth, photo.naturalHeight),
    );
    const element = canvas(
      Math.max(1, Math.round(photo.naturalWidth * scale)),
      Math.max(1, Math.round(photo.naturalHeight * scale)),
    );
    element
      .getContext("2d", { willReadFrequently: true })!
      .drawImage(photo, 0, 0, element.width, element.height);
    return element;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function compress(source: HTMLCanvasElement) {
  const scale = Math.min(1, 272 / Math.max(source.width, source.height));
  const preview = canvas(
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  );
  preview
    .getContext("2d")!
    .drawImage(source, 0, 0, preview.width, preview.height);
  return preview.toDataURL("image/webp", 0.75);
}

function maskedItem(
  source: HTMLCanvasElement,
  mask: Uint8Array,
  maskWidth: number,
  maskHeight: number,
  from: number,
  to: number,
  category?: Category,
  knee?: number,
) {
  const { width, height } = source;
  const pixels = source.getContext("2d")!.getImageData(0, 0, width, height);
  let left = width,
    right = -1,
    top = height,
    bottom = -1,
    count = 0;
  const votes = colorPalette.map(() => 0);
  for (let y = 0; y < height; y++) {
    const maskRow = Math.floor((y * maskHeight) / height) * maskWidth;
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (
        y < from ||
        y >= to ||
        mask[maskRow + Math.floor((x * maskWidth) / width)] !== 4
      ) {
        pixels.data[offset + 3] = 0;
        continue;
      }
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (++count % 11 !== 0) continue;
      let nearest = 0;
      let distance = Infinity;
      colorPalette.forEach(([, red, green, blue], index) => {
        const next =
          (pixels.data[offset] - red) ** 2 +
          (pixels.data[offset + 1] - green) ** 2 +
          (pixels.data[offset + 2] - blue) ** 2;
        if (next < distance) {
          distance = next;
          nearest = index;
        }
      });
      votes[nearest]++;
    }
  }
  if (
    count < Math.max(96, width * height * 0.017) ||
    right - left < 14 ||
    bottom - top < 14
  )
    return;
  const transparent = canvas(width, height);
  transparent.getContext("2d")!.putImageData(pixels, 0, 0);
  const trimWidth = right - left + 1;
  const trimHeight = bottom - top + 1;
  const cropped = canvas(trimWidth + 16, trimHeight + 16);
  cropped
    .getContext("2d")!
    .drawImage(
      transparent,
      left,
      top,
      trimWidth,
      trimHeight,
      8,
      8,
      trimWidth,
      trimHeight,
    );
  const shortBottom =
    knee !== undefined && category === "下装" && bottom < knee - height * 0.04;
  return {
    image: compress(cropped),
    color: colorPalette[votes.indexOf(Math.max(...votes))][0],
    category,
    seasons: shortBottom ? ["夏"] : [],
    warmth: shortBottom ? 1 : 2,
    isolated: true,
  } satisfies DetectedGarment;
}

export async function openAlbumVision() {
  const { FilesetResolver, ImageSegmenter, PoseLandmarker } =
    await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(`${assetPath}/wasm`);
  const segmenter = await ImageSegmenter.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: `${assetPath}/selfie-multiclass.tflite`,
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  });
  let pose:
    Awaited<ReturnType<typeof PoseLandmarker.createFromOptions>> | undefined;
  try {
    pose = await PoseLandmarker.createFromOptions(files, {
      baseOptions: {
        modelAssetPath: `${assetPath}/pose-lite.task`,
        delegate: "CPU",
      },
      runningMode: "IMAGE",
      minPoseDetectionConfidence: 0.6,
    });
  } catch {
    // Clothing segmentation still works without body landmarks.
  }

  return {
    async detect(file: File, allowPartial = false): Promise<DetectedGarment[]> {
      const source = await readPhoto(file);
      const landmarks = pose?.detect(source).landmarks[0];
      const hips = [landmarks?.[23], landmarks?.[24]];
      const waist = hips.every((point) => point && point.visibility > 0.6)
        ? Math.round(((hips[0]!.y + hips[1]!.y) / 2 - 0.025) * source.height)
        : undefined;
      const shouldersVisible = [landmarks?.[11], landmarks?.[12]].every(
        (point) => point && point.visibility > 0.55,
      );
      const knees = [landmarks?.[25], landmarks?.[26]].filter(
        (point) => point && point.visibility > 0.55,
      );
      const knee = knees.length
        ? Math.min(...knees.map((point) => point!.y * source.height))
        : undefined;
      const result = segmenter.segment(source);
      try {
        const mask = result.categoryMask;
        if (mask) {
          const pixels = mask.getAsUint8Array();
          if (
            waist !== undefined &&
            waist > source.height * 0.22 &&
            waist < source.height * 0.85 &&
            shouldersVisible &&
            (knee !== undefined ||
              (allowPartial && waist < source.height * 0.77))
          ) {
            const parts = [
              maskedItem(
                source,
                pixels,
                mask.width,
                mask.height,
                0,
                waist,
                "上装",
              ),
              maskedItem(
                source,
                pixels,
                mask.width,
                mask.height,
                waist,
                source.height,
                "下装",
                knee,
              ),
            ].filter((part) => part !== undefined);
            if (parts.length === 2) return parts;
          }
          const item = maskedItem(
            source,
            pixels,
            mask.width,
            mask.height,
            0,
            source.height,
            shouldersVisible && knee === undefined ? "上装" : undefined,
          );
          if (item) return [item];
        }
        return [
          {
            image: compress(source),
            color: "",
            seasons: [],
            warmth: 2,
            isolated: false,
          },
        ];
      } finally {
        result.close();
      }
    },
    close() {
      pose?.close();
      segmenter.close();
    },
  };
}
