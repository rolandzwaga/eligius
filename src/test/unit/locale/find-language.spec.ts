import {findLanguage} from '@locale/find-language.ts';
import {describe, expect, test} from 'vitest';

describe('findLanguage', () => {
  const languages = {
    configured: 'en-GB',
    available: ['en-US', 'en-GB', 'nl-NL'],
  } as const;

  test.each([
    ['en-us', 'en-US'],
    ['en', 'en-GB'],
    ['NL', 'nl-NL'],
    ['fr', undefined],
    ['nl-BE', undefined],
  ])('given %s, then it gives %s', (wanted, expected) => {
    expect(findLanguage(wanted, languages)).toBe(expected);
  });
});
