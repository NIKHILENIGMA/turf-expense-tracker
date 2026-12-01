import { randomBytes } from 'node:crypto';
import { PUBLIC_SLUG_LENGTH, SLUG_ALPHABET } from '@/constants/slug';

/**
 * Generates an unguessable URL-safe public slug (default 10 chars, ~59 bits of entropy)
 * used for shareable group and session links.
 */
export function generatePublicSlug(length = PUBLIC_SLUG_LENGTH): string {
  const bytes = randomBytes(length);
  let slug = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] ?? 0;
    slug += SLUG_ALPHABET[byte % SLUG_ALPHABET.length];
  }
  return slug;
}
