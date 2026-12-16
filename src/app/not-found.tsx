import Link from "next/link";
import { Compass, Search } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Custom 404 page. */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl flex-col items-center justify-center px-6 text-center">
      <p className="font-display text-6xl font-semibold text-[var(--primary)]">404</p>
      <h1 className="mt-3 font-display text-2xl font-semibold text-foreground">
        This chapter is missing
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
        The page you are looking for does not exist, was removed, or the link is outdated.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href="/explore">
            <Compass className="h-4 w-4" aria-hidden /> Browse novels
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/search">
            <Search className="h-4 w-4" aria-hidden /> Search
          </Link>
        </Button>
      </div>
    </div>
  );
}
