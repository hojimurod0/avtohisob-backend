import { Injectable } from '@nestjs/common';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_ALIASES,
  LANGUAGE_HEADER,
  LANGUAGE_QUERY_PARAM,
  SUPPORTED_LANGUAGES,
} from './i18n.constants.js';
import { DICTIONARIES } from './locales/index.js';
import { SupportedLanguage } from './i18n.types.js';

@Injectable()
export class I18nService {
  private readonly dictionaries = DICTIONARIES;

  /**
   * Resolves language from a raw header string or simple code
   */
  resolveLanguage(rawLanguage?: string | null): SupportedLanguage {
    if (!rawLanguage || typeof rawLanguage !== 'string') {
      return DEFAULT_LANGUAGE;
    }

    const candidates = rawLanguage
      .split(',')
      .map((part) => part.split(';')[0]?.trim().toLowerCase())
      .filter((part): part is string => Boolean(part));

    for (const candidate of candidates) {
      if (candidate in LANGUAGE_ALIASES) {
        return LANGUAGE_ALIASES[candidate];
      }

      if (SUPPORTED_LANGUAGES.includes(candidate as SupportedLanguage)) {
        return candidate as SupportedLanguage;
      }

      const primary = candidate.split('-')[0];
      if (primary && primary in LANGUAGE_ALIASES) {
        return LANGUAGE_ALIASES[primary];
      }
    }

    return DEFAULT_LANGUAGE;
  }

  /**
   * Automatically extracts and resolves language from an Express/Nest request object
   */
  getLanguageFromRequest(request: any): SupportedLanguage {
    if (!request) {
      return DEFAULT_LANGUAGE;
    }

    // 1. Priority: Query param ?lang=ru
    const queryLang = request.query?.[LANGUAGE_QUERY_PARAM];
    if (queryLang && typeof queryLang === 'string') {
      return this.resolveLanguage(queryLang);
    }

    // 2. Priority: Accept-Language header
    const headerLang =
      request.headers?.[LANGUAGE_HEADER] ||
      request.headers?.['Accept-Language'] ||
      request.headers?.['accept-language'];

    if (headerLang && typeof headerLang === 'string') {
      return this.resolveLanguage(headerLang);
    }

    return DEFAULT_LANGUAGE;
  }

  /**
   * Translates a dot-notated key with optional interpolation parameters
   */
  t(
    key: string,
    params?: Record<string, string | number>,
    lang: SupportedLanguage = DEFAULT_LANGUAGE,
  ): string {
    const dictionary =
      this.dictionaries[lang] || this.dictionaries[DEFAULT_LANGUAGE];
    const defaultDict = this.dictionaries[DEFAULT_LANGUAGE];

    const value =
      this.getValueByKey(dictionary, key) ||
      this.getValueByKey(defaultDict, key);

    if (typeof value !== 'string') {
      return key;
    }

    if (!params || Object.keys(params).length === 0) {
      return value;
    }

    return this.interpolate(value, params);
  }

  private getValueByKey(dict: any, key: string): string | undefined {
    const parts = key.split('.');
    let curr = dict;
    for (const part of parts) {
      if (curr === undefined || curr === null) return undefined;
      curr = curr[part];
    }
    return typeof curr === 'string' ? curr : undefined;
  }

  private interpolate(
    template: string,
    params: Record<string, string | number>,
  ): string {
    return template.replace(/\{(\w+)\}/g, (match, paramName) => {
      return params[paramName] !== undefined
        ? String(params[paramName])
        : match;
    });
  }
}
