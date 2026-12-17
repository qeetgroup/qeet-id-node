import type { RequestOptions } from "../../core/options.js";
import type { ListResult } from "../../core/pagination.js";
import { ApiResource, path } from "../../core/resource.js";

/**
 * A template's words in one language, each part on one line, using only the template's variables. Qeet ID
 * adds the rest of the email (the code or link, its expiry, where it was asked from, the footer) in the
 * organization's brand.
 */
export interface EmailLocalizedContent {
  /** Up to 200 characters. */
  subject: string;
  /** Shown after the subject in most inboxes. Up to 200 characters. */
  preheader?: string;
  /** Up to 120 characters. */
  heading: string;
  /** Up to 600 characters. */
  message: string;
  /** The button's words, up to 40 characters: required for a `link` template, not allowed on a `code` one. */
  button_text?: string;
}

/** A template as the editor saves it: its words in English, up to twenty other languages, and the default one. */
export interface EmailTemplateContent {
  /** The English words. */
  content: EmailLocalizedContent;
  /** Other languages, by BCP 47 tag (`hi`, `ta-IN`). */
  translations?: Record<string, EmailLocalizedContent>;
  /** Default `en`. */
  default_locale?: string;
}

/** A template as it is sent: the organization's version (`custom`), or the default. */
export interface EmailTemplate extends EmailTemplateContent {
  key: string;
  name: string;
  /** What it's for, on one line. */
  description: string;
  /** `code` for a code to type; `link` for a button. */
  kind: "code" | "link";
  translations: Record<string, EmailLocalizedContent>;
  default_locale: string;
  /** The variables its words may use. */
  variables: string[];
  custom: boolean;
  delivery_scope: "organization" | "platform";
}

/** What the server supports for templates. */
export interface EmailTemplateCapabilities {
  localization: boolean;
  /** Whether a mail transport is set up, so `sendTest` can send. */
  test_email: boolean;
}

/** The templates, with what the server supports for them. */
export interface EmailTemplateList extends ListResult<EmailTemplate> {
  capabilities: EmailTemplateCapabilities;
}

export interface EmailTemplatePreviewParams {
  vars?: Record<string, string>;
  locale?: string;
  /** Preview unsaved content instead of the saved template. */
  draft?: EmailTemplateContent;
}

/** A rendered template, in the organization's brand, with sample values. */
export interface EmailTemplatePreview {
  subject: string;
  preheader?: string;
  /** The plain text sent beside the HTML. */
  body: string;
  html?: string;
  locale?: string;
}

/** Manages the organization's email templates. The set of templates is fixed; each can be overridden and reset. */
export class EmailTemplates extends ApiResource {
  async list(organizationId: string, options?: RequestOptions): Promise<EmailTemplateList> {
    const response = await this._get<{ items?: EmailTemplate[]; truncated?: boolean; capabilities?: Partial<EmailTemplateCapabilities> }>(
      path`/v1/organizations/${organizationId}/email-templates`,
      undefined,
      options,
    );
    return {
      data: response?.items ?? [],
      truncated: response?.truncated === true,
      capabilities: {
        localization: response?.capabilities?.localization === true,
        test_email: response?.capabilities?.test_email === true,
      },
    };
  }

  async get(organizationId: string, key: string, options?: RequestOptions): Promise<EmailTemplate> {
    return this._get(path`/v1/organizations/${organizationId}/email-templates/${key}`, undefined, options);
  }

  /** Saves the organization's version of a template: its words, translations and default language. */
  async update(organizationId: string, key: string, content: EmailTemplateContent, options?: RequestOptions): Promise<EmailTemplate> {
    return this._send("PUT", path`/v1/organizations/${organizationId}/email-templates/${key}`, content, options);
  }

  /** Discards the override, going back to the platform's default. */
  async reset(organizationId: string, key: string, options?: RequestOptions): Promise<EmailTemplate> {
    return this._send("DELETE", path`/v1/organizations/${organizationId}/email-templates/${key}`, undefined, options);
  }

  /** Renders a template with `vars`. Sends nothing. */
  async preview(
    organizationId: string,
    key: string,
    params: EmailTemplatePreviewParams = {},
    options?: RequestOptions,
  ): Promise<EmailTemplatePreview> {
    return this._request(
      { method: "POST", path: path`/v1/organizations/${organizationId}/email-templates/${key}/preview`, body: params, retrySafe: true },
      options,
    );
  }

  /** Sends a draft to the caller's own address. */
  async sendTest(
    organizationId: string,
    key: string,
    params: { draft: EmailTemplateContent; locale?: string },
    options?: RequestOptions,
  ): Promise<void> {
    await this._send("POST", path`/v1/organizations/${organizationId}/email-templates/${key}/test`, params, options);
  }
}
