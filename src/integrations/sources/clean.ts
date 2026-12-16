/**
 * Shared chapter-markup cleanup for source adapters.
 *
 * Adapters extract a chapter container from the page, then hand it here to
 * drop scripts, ads, share/nav/comment widgets and (optionally) watermark
 * lines. The result is still untrusted HTML: it is sanitized again by
 * `normalizeRichText` before it is stored.
 */

import { attrText, removeElements, stripTags } from "./html";

const JUNK_ATTR_RE =
  /(?:^|[\s_-])(ads?|adsbygoogle|advert\w*|banner|share|social|comments?|disqus|breadcrumbs?|nav|navigation|menu|pagination|pager|donate|patreon|ko-?fi|paypal|footer|header|sidebar|related|recommend\w*|promo\w*)(?:$|[\s_-])/i;

export type CleanChapterOptions = {
  /** Drop whole blocks whose text looks like a watermark/credit line. */
  isBoilerplate?: (text: string) => boolean;
};

function removeBoilerplateBlocks(html: string, isBoilerplate: (text: string) => boolean): string {
  let result = html;
  // Repeat a few times so nested blocks (div > p) are reached after the
  // outer wrapper was processed.
  for (let pass = 0; pass < 3; pass++) {
    result = result.replace(/<(p|span|div|em|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, (match, _tag, inner: string) =>
      isBoilerplate(stripTags(inner)) ? "" : match,
    );
  }
  return result;
}

/** Strip noise elements (and optionally boilerplate lines) from chapter HTML. */
export function cleanChapterMarkup(raw: string, options: CleanChapterOptions = {}): string {
  let html = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|iframe|ins|noscript|template|svg|form|button|input|select|textarea)\b[\s\S]*?<\/\1>/gi,
      "",
    )
    .replace(
      /<(script|style|iframe|ins|noscript|template|svg|form|button|input|select|textarea|link|meta)\b[^>]*\/?>/gi,
      "",
    );

  html = removeElements(html, (tag) => JUNK_ATTR_RE.test(attrText(tag)));
  if (options.isBoilerplate) html = removeBoilerplateBlocks(html, options.isBoilerplate);

  return html.trim();
}
