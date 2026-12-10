// The one definition of a river or gauge page's URL. The sitemap (api-flow), canonical
// tags and in-app links all build from here, so search engines see one address per page.
// Keep this file free of imports: api-flow bundles it into a Worker.

export const SITE_URL = "https://rivers.run";

export const slugify = (text: string) => {
  if (!text) return "";
  const cleaned = text.toString().toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]+/g, "");
  return cleaned.split("-").filter(Boolean).join("-");
};

/**
 * Encodes an id as one path segment. ':' stays escaped (USGS%3A03081500) because
 * Cloudflare answers a raw ':' with a redirect to the escaped form.
 */
export const encodeIdSegment = (id: string | number) => encodeURIComponent(String(id));

export interface PageTarget {
  id: string | number;
  name: string;
  section?: string;
  isGauge?: boolean;
}

/** The canonical path of a river or gauge page, e.g. /gauge/USGS%3A03081500/cheat-river-near-parsons-wv. */
export const riverPagePath = ({ id, name, section, isGauge }: PageTarget) => {
  const slug = [slugify(name), slugify(section ?? "")].filter(Boolean).join("-");
  const base = `/${isGauge ? "gauge" : "river"}/${encodeIdSegment(id)}`;
  return slug ? `${base}/${slug}` : base;
};

/** The canonical path of a community list page, e.g. /lists/abc123/new-river-gorge-classics. */
export const listPagePath = ({ id, title }: { id: string; title: string }) => {
  const base = `/lists/${encodeIdSegment(id)}`;
  const slug = slugify(title);
  return slug ? `${base}/${slug}` : base;
};
