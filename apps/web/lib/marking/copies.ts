import type { Entries } from './merge';

/** Work that the server does not have yet, kept in this browser. It goes away with the next save. */
export interface Copy {
  storedAt: number;
  /** What the server had when the changes were made. */
  base: Entries;
  entries: Entries;
  /** Lines that still wait for a decision. */
  disputed: string[];
}

const PREFIX = 'second-marker:draft:';
// As long as a session. After that, nobody can continue without signing in again.
const MAX_AGE = 12 * 60 * 60 * 1000;

const keyOf = (userId: string, submissionId: string) => `${PREFIX}${userId}:${submissionId}`;
const allKeys = () => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));

function read(key: string): Copy | null {
  try {
    const copy = JSON.parse(localStorage.getItem(key) ?? 'null') as Copy | null;
    return copy && Date.now() - copy.storedAt < MAX_AGE ? copy : null;
  } catch {
    // Not written by this version of the page.
    return null;
  }
}

let isOpen = true;

/** False when the browser does not allow it, or when its space is used up. */
export function storeCopy(userId: string, submissionId: string, copy: Omit<Copy, 'storedAt'>): boolean {
  if (!isOpen) return true;
  try {
    localStorage.setItem(keyOf(userId, submissionId), JSON.stringify({ ...copy, storedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export const readCopy = (userId: string, submissionId: string) => read(keyOf(userId, submissionId));
export const removeCopy = (userId: string, submissionId: string) =>
  localStorage.removeItem(keyOf(userId, submissionId));
export const countCopies = (userId: string) =>
  allKeys().filter((key) => key.startsWith(`${PREFIX}${userId}:`) && read(key)).length;

/** Deletes the copies of other people, and those that are too old. */
export function keepOnlyCopiesOf(userId: string | null): void {
  for (const key of allKeys()) {
    const isOwn = userId === null || key.startsWith(`${PREFIX}${userId}:`);
    if (!isOwn || !read(key)) localStorage.removeItem(key);
  }
}

/** For signing out. This page may still have work open, and must not write it down again. */
export function removeAllCopies(): void {
  isOpen = false;
  for (const key of allKeys()) localStorage.removeItem(key);
}

/** For tests, which sign out and go on. */
export function allowCopies(): void {
  isOpen = true;
}
