import { describe, expect, it } from 'vitest';
import { areaCode, uniqueCode } from './area-code.js';

describe('areaCode', () => {
  it.each([
    ['Shinjuku', 'shinjuku'],
    ['Kawasaki City', 'kawasaki-city'],
    ['Chiba (Makuhari)', 'chiba-makuhari'],
    ['  Saitama -- Omiya  ', 'saitama-omiya'],
    ['Ōta', 'ota'],
    ['成田', 'area'],
  ])('%s → %s', (name, code) => {
    expect(areaCode(name)).toBe(code);
    expect(code).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/); // the service_regions.code check
  });
});

describe('uniqueCode', () => {
  it('keeps a free code, and numbers a taken one', () => {
    expect(uniqueCode('makuhari', [])).toBe('makuhari');
    expect(uniqueCode('ota', ['ota'])).toBe('ota-2');
    expect(uniqueCode('ota', ['ota', 'ota-2', 'ota-3'])).toBe('ota-4');
  });
});
