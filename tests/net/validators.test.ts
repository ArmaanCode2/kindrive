import { describe, expect, it } from 'vitest';
import { clampNickname, isBuild, isClientId, MAX_NICKNAME, sanitizeNickname } from '../../src/net/protocol';

describe('shared nickname rules', () => {
  it('whatever the client keeps, the server accepts (or the client keeps nothing)', () => {
    const inputs = [
      'Ann', '  Ann   Lee  ', '​​​', '​A‍B', 'x'.repeat(40), '😀'.repeat(20),
      'a\u0000b\u0085c', 'é'.repeat(16) + 'é', ' line ', '\ud800lone', 'Name With NBSP',
    ];
    for (const raw of inputs) {
      const kept = clampNickname(raw);
      if (kept === '') expect(sanitizeNickname(raw)).toBeNull();
      else expect(sanitizeNickname(kept)).toBe(kept);
      expect(Array.from(kept).length).toBeLessThanOrEqual(MAX_NICKNAME);
    }
  });

  it('a nickname of only zero-width characters is empty on the client and rejected by the server', () => {
    expect(clampNickname('​‌‍﻿')).toBe('');
    expect(sanitizeNickname('​‌‍﻿')).toBeNull();
  });
});

describe('client id and build checks', () => {
  it('accepts UUIDs and git-hash builds, rejects anything else', () => {
    expect(isClientId('0b9f6f2e-3c51-4d8e-9a43-0b5a2c1d9e77')).toBe(true);
    expect(isClientId('bad id')).toBe(false);
    expect(isClientId('x'.repeat(65))).toBe(false);
    expect(isClientId(null)).toBe(false);
    expect(isBuild('dev')).toBe(true);
    expect(isBuild('cea8407a1b-m4x2k9q0')).toBe(true);
    expect(isBuild('x'.repeat(33))).toBe(false);
    expect(isBuild('tab\there')).toBe(false);
  });
});
