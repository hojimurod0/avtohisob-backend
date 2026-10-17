import { SupportedLanguage } from './i18n.types.js';

export const DEFAULT_LANGUAGE: SupportedLanguage = 'uz-latn';

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  'uz-latn',
  'uz-cyrl',
  'ru',
  'en',
];

export const LANGUAGE_HEADER = 'accept-language';
export const LANGUAGE_QUERY_PARAM = 'lang';

export const LANGUAGE_ALIASES: Record<string, SupportedLanguage> = {
  uz: 'uz-latn',
  'uz-latn': 'uz-latn',
  'uz-uz': 'uz-latn',
  'uz-cyrl': 'uz-cyrl',
  'uz-cr': 'uz-cyrl',
  ru: 'ru',
  'ru-ru': 'ru',
  en: 'en',
  'en-us': 'en',
  'en-gb': 'en',
};
