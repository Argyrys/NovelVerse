"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Route error boundary with retry. */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[novelverse] route error:", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--destructive)_14%,transparent)] text-[var(--destructive)]">
        <AlertTriangle className="h-7 w-7" aria-hidden />
      </div>
      <h1 className="font-display text-2xl font-semibold text-foreground">Something went wrong</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
        We hit an unexpected error while loading this page.
        {error.digest ? ` (reference ${error.digest})` : ""} Try again, or come back a little later.
      </p>
      <div className="mt-6 flex gap-3">
        <Button onClick={reset}>
          <RotateCcw className="h-4 w-4" aria-hidden /> Try again
        </Button>
        <Button asChild variant="outline">
          <Link href="/">Back to home</Link>
        </Button>
      </div>
    </div>
  );
}
