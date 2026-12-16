import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { Logo } from "@/components/brand/logo";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NavLinks } from "./nav-links";
import { SearchForm } from "./search-form";
import { AuthButtons, UserMenu } from "./user-menu";
import { MobileNav } from "./mobile-nav";

/**
 * Sticky site header (server component — the session is resolved on the
 * server, no client round-trip). Action links are only rendered once their
 * target pages ship, so the header never contains dead ends.
 */
export async function SiteHeader() {
  const user = await getCurrentUser();
  const canModerate = userHasPermission(user, "report:handle");
  const canAdmin = userHasPermission(user, "user:manage");

  return (
    <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_88%,transparent)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-5 sm:px-6">
        <Logo />

        <NavLinks className="hidden xl:flex" />

        <SearchForm className="ml-auto hidden w-full max-w-xs md:block xl:max-w-sm" />

        <div className="ml-auto flex items-center gap-2 md:ml-0">
          {user ? <NotificationBell /> : null}
          {user ? (
            <div className="hidden sm:block">
              <UserMenu
                user={{ name: user.name, email: user.email, image: user.image, role: user.role }}
                canModerate={canModerate}
                canAdmin={canAdmin}
              />
            </div>
          ) : (
            <div className="hidden sm:block">
              <AuthButtons />
            </div>
          )}
          <MobileNav
            user={
              user ? { name: user.name, email: user.email, image: user.image, role: user.role } : null
            }
            canModerate={canModerate}
            canAdmin={canAdmin}
          />
        </div>
      </div>
    </header>
  );
}
