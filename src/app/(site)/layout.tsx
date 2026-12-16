import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

/**
 * Every public page resolves the session server-side (header, bookmarks,
 * recommendations), so the whole segment renders dynamically per request.
 */
export const dynamic = "force-dynamic";

/** Chrome for all public website routes (excludes the distraction-free reader). */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </>
  );
}
