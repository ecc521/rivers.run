import type { Env } from "../index";
import { logToD1 } from "../utils/logger";
import { SITE_URL, riverPagePath, listPagePath } from "../../../src/utils/pageUrls";

const xmlEscape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;").replace(/"/g, "&quot;");

export async function generateSitemap(env: Env, registryMetadata: Record<string, any>) {
    console.log("Generating Sitemap with streams...");
    try {
        const date = new Date().toISOString().split('T')[0];

        // 1. Fetch D1 data
        const [riverNamesRaw, listsRaw] = await env.DB.batch([
            env.DB.prepare("SELECT id, name, section FROM rivers"),
            env.DB.prepare("SELECT id, title FROM community_lists WHERE is_published = 1")
        ]);

        const curatedRivers = (riverNamesRaw.results as any[]) || [];
        const curatedRiverIdsSet = new Set(curatedRivers.map(r => r.id));
        const lists = (listsRaw.results as any[]) || [];

        // 2. Build XML string for R2
        let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

        // Static Routes
        const staticRoutes = ['', '/map', '/lists', '/clubs', '/faq', '/terms', '/privacy', '/disclaimer'];
        for (const route of staticRoutes) {
            const p = (route === '' || route === '/map') ? '1.0' : '0.8';
            xml += `  <url>\n    <loc>${SITE_URL}${route}</loc>\n    <lastmod>${date}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${p}</priority>\n  </url>\n`;
        }

        // Curated Rivers (Priority 0.7)
        for (const river of curatedRivers) {
            const loc = xmlEscape(SITE_URL + riverPagePath(river));
            xml += `  <url>\n    <loc>${loc}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
        }

        // Standalone Gauges (Priority 0.4)
        for (const [fullId, meta] of Object.entries(registryMetadata)) {
            if (curatedRiverIdsSet.has(fullId)) continue; 
            const loc = xmlEscape(SITE_URL + riverPagePath({ id: fullId, name: meta.name || fullId, section: meta.section, isGauge: true }));
            xml += `  <url>\n    <loc>${loc}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.4</priority>\n  </url>\n`;
        }

        // Public Lists (Priority 0.5)
        for (const list of lists) {
            xml += `  <url>\n    <loc>${xmlEscape(SITE_URL + listPagePath(list))}</loc>\n    <changefreq>weekly</changefreq>\n    <priority>0.5</priority>\n  </url>\n`;
        }

        xml += `</urlset>`;

        const encoder = new TextEncoder();
        const buffer = encoder.encode(xml);

        // Start the R2 put
        await env.FLOW_STORAGE.put("sitemap.xml", buffer, {
            httpMetadata: { contentType: "application/xml" }
        });

        await logToD1(env, "INFO", "maintenance", "Sitemap generation successful.");
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await logToD1(env, "ERROR", "maintenance", `Sitemap generation failed: ${msg}`, e);
        console.error("Sitemap generation failed:", e);
    }
}
