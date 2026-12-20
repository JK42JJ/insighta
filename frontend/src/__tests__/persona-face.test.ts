import { describe, expect, it } from 'vitest';

import { PERSONA_FACES } from '@/features/edition/edition-model';
import { faceUrl } from '@/features/edition/PersonaFace';

describe('faceUrl', () => {
  it('has a built file for every face there is', () => {
    for (const face of PERSONA_FACES) {
      expect(faceUrl(face), face).toMatch(/\.webp/);
    }
  });

  it('gives each face its own file', () => {
    expect(new Set(PERSONA_FACES.map(faceUrl)).size).toBe(PERSONA_FACES.length);
  });
});
