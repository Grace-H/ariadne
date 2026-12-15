import type { ImageType } from '@ariadne/contracts';

interface Picture {
  mediaType: ImageType;
  data: string;
}

/** The prompt, after the pictures that go with it when there are any. */
export function claudeContent(
  prompt: string,
  pictures: readonly Picture[] = [],
) {
  if (pictures.length === 0) return prompt;
  return [
    ...pictures.map((picture) => ({
      type: 'image' as const,
      source: {
        type: 'base64' as const,
        media_type: picture.mediaType,
        data: picture.data,
      },
    })),
    { type: 'text' as const, text: prompt },
  ];
}

export function codexInput(text: string, pictures: readonly Picture[] = []) {
  return [
    ...pictures.map((picture) => ({
      type: 'image',
      url: `data:${picture.mediaType};base64,${picture.data}`,
    })),
    { type: 'text', text, text_elements: [] },
  ];
}
