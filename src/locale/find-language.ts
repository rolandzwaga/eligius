import type {TLanguageCode} from './types.ts';

/** The languages of a configuration */
export interface IConfiguredLanguages {
  /** The configured `language` */
  readonly configured: TLanguageCode;
  /** The keys of the configured `locales` */
  readonly available: readonly TLanguageCode[];
}

/** The language of a code, without the region: `nl` for `nl-NL` */
export function primaryLanguage(code: string): string {
  return code.split('-')[0].toLowerCase();
}

/**
 * The available language that `wanted` names, as a code (`nl-NL`) or as a
 * language (`nl`). When several regions fit, the configured one goes first.
 *
 * @param wanted - A code or a language, in any letter case
 * @param languages - The languages of the configuration
 * @returns The code as the configuration writes it, or `undefined`
 *
 * @example
 * findLanguage('en', {configured: 'en-GB', available: ['en-US', 'en-GB']}); // 'en-GB'
 */
export function findLanguage(
  wanted: string,
  {configured, available}: IConfiguredLanguages
): TLanguageCode | undefined {
  const name = wanted.toLowerCase();
  return (
    available.find(code => code.toLowerCase() === name) ??
    [configured, ...available].find(
      code => primaryLanguage(code) === name && available.includes(code)
    )
  );
}
