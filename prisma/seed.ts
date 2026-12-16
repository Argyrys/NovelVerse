/**
 * NovelVerse database seed (clean).
 *
 * Seeds only what the platform needs to function:
 * - genre/tag taxonomy
 * - demo accounts (admin/author/reader/translator)
 * - role-permission defaults (so RBAC is explicit in DB)
 *
 * No demo novels/chapters/community content are seeded.
 * Use the Gutendex importer (/admin/import) or the author studio to add content.
 *
 * Run with: pnpm db:seed
 */
import { PrismaClient, type UserRole } from "@prisma/client";
import { auth } from "../src/server/auth/auth";
import { PERMISSIONS, permissionsForRole } from "../src/modules/auth/permissions";
import { GENRES, TAGS } from "../src/modules/novels/taxonomy";
import { slugify, randomSlugSuffix } from "../src/lib/slug";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "NovelVerse!2026";

async function ensureUser(email: string, name: string, role: UserRole) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return prisma.user.update({ where: { id: existing.id }, data: { role, emailVerified: true } });
  }
  await auth.api.signUpEmail({ body: { email, name, password: DEMO_PASSWORD } });
  return prisma.user.update({
    where: { email },
    data: { role, emailVerified: true, username: slugify(name) + "-" + randomSlugSuffix(4) },
  });
}

async function main() {
  console.log("Seeding NovelVerse (clean: no demo novels)...");

  for (const genre of GENRES) {
    await prisma.genre.upsert({
      where: { slug: slugify(genre.name) },
      update: { description: genre.description, color: genre.color },
      create: { name: genre.name, slug: slugify(genre.name), description: genre.description, color: genre.color },
    });
  }
  for (const name of TAGS) {
    await prisma.tag.upsert({ where: { slug: slugify(name) }, update: {}, create: { name, slug: slugify(name) } });
  }

  const admin = await ensureUser("admin@novelverse.test", "Ada Admin", "ADMIN");
  const author = await ensureUser("author@novelverse.test", "Elara Voss", "AUTHOR");
  await ensureUser("reader@novelverse.test", "Rowan Reader", "READER");
  await ensureUser("translator@novelverse.test", "Tomas Trace", "TRANSLATOR");

  await prisma.author.upsert({
    where: { userId: author.id },
    update: {},
    create: {
      userId: author.id,
      penName: "Elara Voss",
      slug: "elara-voss",
      bio: "Author account. Add your own novels from the Author Studio.",
      verified: true,
    },
  });

  // Seed the permission catalog and explicit role-permission defaults (mirrors
  // the code matrix) so the admin panel shows a baseline it can edit.
  for (const key of Object.keys(PERMISSIONS) as Array<keyof typeof PERMISSIONS>) {
    await prisma.permission.upsert({
      where: { key },
      update: { description: PERMISSIONS[key] },
      create: { key, description: PERMISSIONS[key] },
    });
  }

  const ROLES: UserRole[] = ["GUEST", "READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"];
  for (const role of ROLES) {
    for (const permissionKey of permissionsForRole(role)) {
      const permission = await prisma.permission.findUniqueOrThrow({ where: { key: permissionKey } });
      await prisma.rolePermission.upsert({
        where: { role_permissionId: { role, permissionId: permission.id } },
        update: {},
        create: { role, permissionId: permission.id },
      });
    }
  }

  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: "SEED_CLEAN",
      targetType: "System",
      targetId: admin.id,
      metadata: { note: "Clean seed (taxonomy + accounts + role permissions). No demo novels." },
    },
  });

  console.log("Clean seed complete.");
  console.log("Accounts: admin/author/reader/translator@novelverse.test  password:", DEMO_PASSWORD);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
