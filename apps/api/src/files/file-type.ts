/** The types that a browser shows by itself, and the bytes that they begin with. */
const SIGNATURES = [
  { type: 'application/pdf', extension: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { type: 'image/png', extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'image/jpeg', extension: 'jpg', bytes: [0xff, 0xd8, 0xff] },
] as const;

export const ATTACHMENT_TYPES = SIGNATURES.map((entry) => entry.type);
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];
export const LONGEST_SIGNATURE = 8;

/** What the file is by its first bytes. Its name and the type that the sender gave prove nothing. */
export function detectType(start: Uint8Array): AttachmentType | null {
  return SIGNATURES.find(({ bytes }) => bytes.every((byte, index) => start[index] === byte))?.type ?? null;
}

export const extensionOf = (type: string) => SIGNATURES.find((entry) => entry.type === type)?.extension ?? 'bin';
