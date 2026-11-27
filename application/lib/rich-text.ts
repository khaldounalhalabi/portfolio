import sanitizeHtml from "sanitize-html";

const sanitizerOptions: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "strong",
    "em",
    "u",
    "s",
    "blockquote",
    "ul",
    "ol",
    "li",
    "h2",
    "h3",
    "h4",
    "a",
    "code",
    "pre",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  transformTags: {
    a: (_tagName, attribs) => ({
      tagName: "a",
      attribs: {
        ...attribs,
        rel: "noopener noreferrer",
        target: "_blank",
      },
    }),
  },
};

export function sanitizeRichText(value: string | null | undefined) {
  return sanitizeHtml(value ?? "", sanitizerOptions);
}

export function stripRichText(value: string | null | undefined) {
  // Separate text from adjacent paragraphs and list items before removing tags.
  const withSpaces = (value ?? "").replace(
    /<\/(?:p|li|h[1-6]|blockquote|div|pre|td|th)>|<br\s*\/?>/gi,
    "$& ",
  );
  return sanitizeHtml(withSpaces, {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasRichTextContent(value: string | null | undefined) {
  return stripRichText(value).length > 0;
}
