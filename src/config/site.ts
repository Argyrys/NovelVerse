/** Global site configuration (no secrets — client safe). */

const SUPPORT_EMAIL = "support@novelverse.app";
const COPYRIGHT_EMAIL = "copyright@novelverse.app";

export const siteConfig = {
  name: "NovelVerse",
  tagline: "Read. Discover. Create.",
  description:
    "NovelVerse is a unified novel platform: discover original stories, follow authorized sources, read in your language and publish your own work.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? process.env.RENDER_EXTERNAL_URL ?? "http://localhost:3000",
  links: {
    support: `mailto:${SUPPORT_EMAIL}`,
    copyright: `mailto:${COPYRIGHT_EMAIL}`,
  },
  /** Only routes that exist today — links are added when the page ships. */
  nav: [
    { title: "Explore", href: "/explore" },
    { title: "Rankings", href: "/rankings" },
    { title: "Genres", href: "/genres" },
    { title: "Library", href: "/library" },
    { title: "Originals", href: "/explore?origin=ORIGINAL" },
  ],
  footerNav: [
    {
      title: "Discover",
      links: [
        { title: "Explore", href: "/explore" },
        { title: "Rankings", href: "/rankings" },
        { title: "Genres", href: "/genres" },
        { title: "Search", href: "/search" },
      ],
    },
    {
      title: "Account",
      links: [
        { title: "Sign in", href: "/login" },
        { title: "Create account", href: "/register" },
      ],
    },
    {
      title: "Support",
      links: [
        { title: "Contact us", href: `mailto:${SUPPORT_EMAIL}` },
        { title: "Copyright & takedowns", href: "/takedown" },
      ],
    },
  ],
} as const;

export type SiteConfig = typeof siteConfig;
