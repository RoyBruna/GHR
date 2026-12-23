import { describe, expect, it } from 'vitest';
import { generateUuidV7, validatePasswordPolicy } from '../../index';

describe('Password policy', () => {
  it('accepts strong compliant passwords', () => {
    const result = validatePasswordPolicy('Operacion!2026#Segura', {
      email: 'maria@hotel.com',
      hotelName: 'GHR Grand',
    });
    expect(result.valid).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it('rejects short, simple, common, or contextual passwords', () => {
    expect(validatePasswordPolicy('Ab1!short').valid).toBe(false);
    expect(validatePasswordPolicy('alllowercase1234!').valid).toBe(false);
    expect(validatePasswordPolicy('NoSymbols123456').valid).toBe(false);
    expect(validatePasswordPolicy('Password123!').valid).toBe(false);

    const withEmail = validatePasswordPolicy('Maria2026!#Strong', {
      email: 'maria@hotel.com',
    });
    expect(withEmail.valid).toBe(false);
  });
});

describe('UUIDv7 generator', () => {
  it('produces RFC 9562 version 7 UUIDs with chronological ordering', async () => {
    const first = generateUuidV7();
    await new Promise((resolve) => setTimeout(resolve, 2));
    const second = generateUuidV7();

    const uuidV7Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(first).toMatch(uuidV7Regex);
    expect(second).toMatch(uuidV7Regex);
    expect(first < second).toBe(true);
  });
});
