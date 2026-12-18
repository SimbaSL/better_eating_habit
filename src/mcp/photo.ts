import type { ImageMediaType, PhotoInput } from "../ai/foodAi.js";
import { UserInputError } from "../service.js";

/** Largest decoded photo accepted inline. The Today screen shrinks photos well below this. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const satisfies readonly ImageMediaType[];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export interface PhotoArgs {
  photoUrl?: string | undefined;
  photoBase64?: string | undefined;
  mediaType?: string | undefined;
}

/**
 * Accepts either an https link (from the platform's photo storage) or inline base64.
 * When `allowedHosts` is set, links must point at one of those hosts.
 */
export function toPhotoInput(args: PhotoArgs, allowedHosts: readonly string[]): PhotoInput {
  if (args.photoUrl && args.photoBase64) throw new UserInputError("Send one photo, not two.");

  if (args.photoUrl) {
    let url: URL;
    try {
      url = new URL(args.photoUrl);
    } catch {
      throw new UserInputError("That photo link isn't valid.");
    }
    if (url.protocol !== "https:") throw new UserInputError("Photo links must use https.");
    if (allowedHosts.length > 0 && !allowedHosts.includes(url.hostname)) {
      throw new UserInputError("Photos must come from Better Human's photo storage.");
    }
    return { kind: "url", url: url.toString() };
  }

  if (args.photoBase64) {
    const mediaType = args.mediaType as ImageMediaType;
    if (!MEDIA_TYPES.includes(mediaType))
      throw new UserInputError("Use a JPEG, PNG or WebP photo.");
    const data = args.photoBase64.replace(/^data:[^,]*,/, "");
    if (!BASE64.test(data)) throw new UserInputError("The photo data is damaged.");
    if (Math.floor((data.length * 3) / 4) > MAX_PHOTO_BYTES) {
      throw new UserInputError("The photo is too large. Please use one under 5 MB.");
    }
    return { kind: "base64", data, mediaType };
  }

  throw new UserInputError("Add a photo.");
}
