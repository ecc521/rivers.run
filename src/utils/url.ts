import { SITE_URL, riverPagePath, listPagePath, type PageTarget } from "./pageUrls";

export const PRODUCTION_URL = SITE_URL;

/**
 * Generates a base URL for shareable links that always points to the production site.
 * This avoids issue where internal Capacitor origins (capacitor://...) are used for shares.
 * 
 * @param path The path to append to the production URL, should start with /
 * @returns A full URL string
 */
export const getShareBaseUrl = (path?: string) => {
    // Standardize the path to ensure it starts with /
    let cleanPath = path || "/";
    if (!cleanPath.startsWith("/")) {
        cleanPath = "/" + cleanPath;
    }
    
    // Always use production for shareable links as requested
    return `${PRODUCTION_URL}${cleanPath}`;
};
/**
 * Generates a full shareable URL for a specific river.
 * 
 * @param river The river object (minimal fields name, id, and section required)
 * @returns A full URL string
 */
export const getRiverShareUrl = (river: PageTarget) => getShareBaseUrl(riverPagePath(river));

/**
 * Generates a full shareable URL for a list's detail page (title, description,
 * river count, Clone action) — matches the /lists/{id}/{slug} shape emitted by
 * the sitemap generator in api-flow/src/services/sitemap.ts.
 */
export const getListShareUrl = (list: { id: string, title: string }) => getShareBaseUrl(listPagePath(list));
