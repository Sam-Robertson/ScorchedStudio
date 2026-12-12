// app/sitemap.ts
//
// The public pages, for search engines and AI assistants (ChatGPT sent 231
// visits in late 2026 without anything pointing it at the right pages). Uses
// the www host because the apex domain redirects every request.
import type { MetadataRoute } from "next";
import { getAllPosts } from "@/lib/posts";

const SITE = "https://www.scorchedstudio.com";

const PAGES = ["", "/book", "/locations", "/hours", "/group-events", "/memberships", "/courses", "/gallery", "/faq", "/blog", "/contact", "/careers"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getAllPosts().catch(() => []);
  return [
    ...PAGES.map((path) => ({ url: `${SITE}${path}` })),
    ...posts.map((p) => ({ url: `${SITE}/blog/${p.slug}`, lastModified: p.date })),
  ];
}
