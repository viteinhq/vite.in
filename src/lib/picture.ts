// The picture of an invitation, for the server and for its pages.

/** The files of a picture, the largest first. One that was smaller keeps its width in both. */
export const PICTURE_WIDTHS = [1600, 800] as const;
export type PictureWidth = (typeof PICTURE_WIDTHS)[number];

export const MAX_ALT = 200;

/** JPEG comes first: Safari then turns photos in the format HEIC into it. */
export const PICTURE_TYPES = 'image/jpeg,image/png,image/webp';

/** The part that stays visible when a picture is higher than its place. */
export const FOCUS = ['top', 'center', 'bottom'] as const;
export type Focus = (typeof FOCUS)[number];
export const DEFAULT_FOCUS: Focus = 'center';
export const isFocus = (value: unknown): value is Focus => FOCUS.some((focus) => focus === value);

export interface PictureDetails {
  /** What the picture shows. Without it, the picture is decoration. */
  alt: string | null;
  focus: Focus;
}
export interface StoredPicture extends PictureDetails {
  id: string;
}

/** A picture as an invitation shows it. */
export interface Picture extends PictureDetails {
  src: string;
  srcset: string;
}

/** Adds the addresses. They say nothing about the files, and end with the picture. */
export function pictureOf(
  publicId: string,
  stored: StoredPicture | undefined
): Picture | undefined {
  if (!stored) return undefined;
  const { id, alt, focus } = stored;
  const address = (width: PictureWidth) => `/e/${publicId}/image/${id}/${width}`;
  const srcset = PICTURE_WIDTHS.map((width) => `${address(width)} ${width}w`).join(', ');
  return { src: address(800), srcset, alt, focus };
}

/** `connection` only comes from the page, when no answer has arrived. */
export type PictureProblem =
  | 'connection'
  | 'missing'
  | 'large'
  | 'format'
  | 'heic'
  | 'pixels'
  | 'unreadable'
  | 'slow'
  | 'busy'
  | 'storage';

/** What the form of a picture contains, also when it cannot be accepted. */
export interface PictureValues {
  alt: string;
  focus: Focus;
}
export interface PictureProblems {
  picture?: PictureProblem;
  alt?: true;
  focus?: true;
}
