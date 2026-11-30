/** Renders a single JSON-LD structured-data block. `data` should be a plain schema.org object (or array of them) - never user-controlled HTML, since this bypasses React's escaping by design (that's how script tags work). */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  // Escaping `<` prevents a literal "</script>" inside any string value from
  // prematurely closing the tag - standard practice for JSON embedded in a
  // script element, not just a defensive nicety.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
