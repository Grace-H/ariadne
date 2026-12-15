import { z } from 'zod';
import { MAX_PICTURE_BYTES } from './conversation-attachments.ts';
import { sniffImageType } from './file-types.ts';
import { MAX_FILE_BYTES } from './files.ts';

export const MAX_RUN_PICTURES = 4;
export const RunPictureType = z.enum(['image/png', 'image/jpeg', 'image/webp']);

const RunPicture = z
  .object({
    mediaType: RunPictureType,
    data: z
      .string()
      .min(4, { abort: true })
      .max(4 * Math.ceil(MAX_PICTURE_BYTES / 3), { abort: true })
      .pipe(z.base64({ abort: true })),
  })
  .refine(({ mediaType, data }) => {
    // The first 12 bytes identify every supported format.
    const header = Uint8Array.from(atob(data.slice(0, 16)), (c) =>
      c.charCodeAt(0),
    );
    return sniffImageType(header) === mediaType;
  });
export type RunPicture = z.infer<typeof RunPicture>;

function byteLength({ data }: RunPicture) {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

/** Leave room for the prompt and base64 expansion in the 8 MiB host message. */
export const RunPictures = z
  .array(RunPicture)
  .max(MAX_RUN_PICTURES)
  .refine(
    (pictures) =>
      pictures.reduce((total, picture) => total + byteLength(picture), 0) <=
      MAX_FILE_BYTES,
  );
