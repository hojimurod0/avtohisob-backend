export type SupportedLanguage = 'uz-latn' | 'uz-cyrl' | 'ru' | 'en';

export interface I18nLocaleDictionary {
  common: {
    success: string;
    error: string;
    unauthorized: string;
    forbidden: string;
    not_found: string;
    validation_failed: string;
    internal_error: string;
    too_many_requests: string;
    deleted_success: string;
    updated_success: string;
    created_success: string;
  };
  auth: {
    otp_sent: string;
    otp_invalid: string;
    otp_expired: string;
    otp_limit_exceeded: string;
    otp_wait_resend: string;
    registered_success: string;
    login_success: string;
    logout_success: string;
    token_refreshed: string;
    user_blocked: string;
    user_not_found: string;
    invalid_credentials: string;
  };
  car: {
    listing_created: string;
    listing_updated: string;
    listing_deleted: string;
    listing_not_found: string;
    favorite_added: string;
    favorite_removed: string;
    inquiry_submitted: string;
    inquiry_updated: string;
  };
  dealer: {
    created: string;
    updated: string;
    not_found: string;
    review_added: string;
  };
  errors: Record<string, string>;
}
