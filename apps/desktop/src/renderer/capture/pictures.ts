import { IMAGE_TYPES, MAX_CAPTURE_PICTURES } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { errorText } from '../error-text.ts';
import { prepareImage } from '../images.ts';

/** A pasted picture: its stored id once the host has it. */
export interface Picture {
  id?: string;
  /** The upload ended without the host holding the picture. */
  failed?: boolean;
  readonly file: File;
  stored: Promise<string | undefined>;
}

export interface PicturesOptions {
  api: Pick<AriadneBridge, 'call'>;
  /** A picture was added, stored or dropped. */
  onChange(): void;
  /** A picture could not be added, in words for the user. */
  onError(message: string): void;
}

const isPicture = (file: File) =>
  (IMAGE_TYPES as readonly string[]).includes(file.type);

/**
 * The pictures in a paste that holds nothing else: an app's picture of
 * copied text or cells beside the text stays text (docs/lessons.md).
 */
function pastedPictures(data: DataTransfer | null): File[] {
  if (!data || data.getData('text/plain').trim()) return [];
  const files = [...data.files];
  return files.length > 0 && files.every(isPicture) ? files : [];
}

/** Bytes as base64, for `files.upload`. */
function base64(bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      resolve(url.slice(url.indexOf(',') + 1));
    });
    reader.addEventListener('error', () =>
      reject(new Error('This picture could not be read.')),
    );
    reader.readAsDataURL(new Blob([new Uint8Array(bytes)]));
  });
}

/**
 * Pictures pasted into a capture box, each stored with the host as soon
 * as it is pasted, so saving the note only waits for the last ones.
 */
export function createPictures(options: PicturesOptions) {
  const { api } = options;
  let pictures: Picture[] = [];

  async function store(file: File): Promise<string | undefined> {
    try {
      const { type, bytes } = await prepareImage(file);
      const data = await base64(bytes);
      return (await api.call('files.upload', { type, data })).id;
    } catch (error) {
      options.onError(`Picture not added: ${errorText(error)}`);
      return undefined;
    }
  }

  /** Uploads the picture; a failed one stays, to retry or remove. */
  function upload(picture: Picture): void {
    picture.failed = false;
    const stored = store(picture.file);
    picture.stored = stored;
    void stored.then((id) => {
      if (!pictures.includes(picture) || picture.stored !== stored) return;
      if (id) picture.id = id;
      else picture.failed = true;
      options.onChange();
    });
  }

  function add(file: File): void {
    const picture: Picture = { file, stored: Promise.resolve(undefined) };
    pictures.push(picture);
    upload(picture);
  }

  return {
    get all(): readonly Picture[] {
      return pictures;
    },
    /** Takes a paste that is only pictures; true when it took it. */
    paste(event: ClipboardEvent): boolean {
      const files = pastedPictures(event.clipboardData);
      if (files.length === 0) return false;
      event.preventDefault();
      const room = MAX_CAPTURE_PICTURES - pictures.length;
      if (files.length > room)
        options.onError(`A note holds up to ${MAX_CAPTURE_PICTURES} pictures.`);
      for (const file of files.slice(0, Math.max(0, room))) add(file);
      options.onChange();
      return true;
    },
    /** Uploads a failed picture again. */
    retry(picture: Picture): void {
      if (!picture.failed || !pictures.includes(picture)) return;
      upload(picture);
      options.onChange();
    },
    remove(picture: Picture): void {
      pictures = pictures.filter((each) => each !== picture);
      options.onChange();
    },
    /**
     * The stored pictures' ids, once every upload has ended. Throws while
     * one stays failed, so the note never goes without it unseen.
     */
    async read(): Promise<string[]> {
      const stored = await Promise.all(pictures.map((each) => each.stored));
      if (stored.includes(undefined))
        throw new Error('A picture was not added. Retry it or remove it.');
      return stored.filter((id): id is string => id !== undefined);
    },
    clear(): void {
      pictures = [];
    },
  };
}
