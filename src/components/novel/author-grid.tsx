import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatCompactNumber } from "@/lib/format";

type Author = {
  id: string;
  penName: string;
  slug: string;
  avatarUrl: string | null;
  verified: boolean;
  novelCount: number;
  followerCount: number;
};

/** Popular authors row for the homepage. */
export function AuthorGrid({ authors }: { authors: Author[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {authors.map((author) => (
        <Link
          key={author.id}
          href={`/authors/${author.slug}`}
          className="group flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 transition-all hover:-translate-y-0.5 hover:border-[var(--primary)]"
        >
          <Avatar className="h-11 w-11 border border-[var(--border)]">
            {author.avatarUrl ? <AvatarImage src={author.avatarUrl} alt="" /> : null}
            <AvatarFallback>{author.penName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="flex items-center gap-1 truncate text-sm font-medium text-foreground group-hover:text-[var(--primary)]">
              {author.penName}
              {author.verified ? (
                <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" aria-label="Verified author" />
              ) : null}
            </p>
            <p className="truncate text-xs text-[var(--muted-foreground)]">
              {author.novelCount} novels · {formatCompactNumber(author.followerCount)} followers
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}
