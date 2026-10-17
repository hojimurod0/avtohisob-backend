import { I18nLocaleDictionary, SupportedLanguage } from '../i18n.types.js';
import { uzLatn } from './uz-latn.js';
import { uzCyrl } from './uz-cyrl.js';
import { ru } from './ru.js';
import { en } from './en.js';

export const DICTIONARIES: Record<SupportedLanguage, I18nLocaleDictionary> = {
  'uz-latn': uzLatn,
  'uz-cyrl': uzCyrl,
  ru,
  en,
};
