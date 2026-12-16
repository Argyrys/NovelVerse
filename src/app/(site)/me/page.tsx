import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { ProfileSettingsForm } from "@/components/profile/settings-form";
import { AvatarUpload } from "@/components/profile/avatar-upload";
import { Badge } from "@/components/ui/badge";

const FONT_FAMILIES = ["serif", "sans", "mono"] as const;
const THEMES = ["dark", "light", "sepia"] as const;

export const metadata: Metadata = {
  title: "Profile",
  description: "Your account details and reading preferences.",
};

export default async function MePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [settings, profile] = await Promise.all([
    prisma.userSettings.findUnique({ where: { userId: user.id } }),
    prisma.userProfile.findUnique({ where: { userId: user.id }, select: { avatarUrl: true } }),
  ]);

  const values = {
    fontSize: settings?.fontSize ?? 18,
    fontFamily: (FONT_FAMILIES as readonly string[]).includes(settings?.fontFamily ?? "")
      ? (settings?.fontFamily as (typeof FONT_FAMILIES)[number])
      : "serif",
    lineHeight: settings?.lineHeight ?? 1.75,
    readingWidth: settings?.readingWidth ?? 680,
    theme: (THEMES as readonly string[]).includes(settings?.theme ?? "")
      ? (settings?.theme as (typeof THEMES)[number])
      : "dark",
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-8">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">Profile</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">Account details and reader preferences.</p>
      </header>

      <section className="mb-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="mb-4 font-display text-lg font-semibold text-foreground">Account</h2>
        <div className="mb-5 border-b border-[var(--border)] pb-5">
          <AvatarUpload initialUrl={profile?.avatarUrl ?? null} name={user.name ?? user.email} />
        </div>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--muted-foreground)]">Name</dt>
            <dd className="text-foreground">{user.name}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--muted-foreground)]">Email</dt>
            <dd className="text-foreground">{user.email}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--muted-foreground)]">Role</dt>
            <dd>
              <Badge variant="default" className="capitalize">{user.role}</Badge>
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="mb-1 font-display text-lg font-semibold text-foreground">Reading preferences</h2>
        <p className="mb-5 text-sm text-[var(--muted-foreground)]">
          These apply to the reader (font, line height, width, theme).
        </p>
        <ProfileSettingsForm initial={values} />
      </section>
    </div>
  );
}
