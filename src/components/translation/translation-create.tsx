"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Languages, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { languageLabel, COMMON_LANGUAGES } from "@/modules/translations/languages";

type NovelOption = { id: string; title: string; language: string };

/**
 * "New translation" panel: search a novel, pick the language pair and start
 * a project. Prefilled via ?novel=<id> from a novel's Editions sidebar.
 */
export function TranslationCreate({ defaultNovelId }: { defaultNovelId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(!!defaultNovelId);
  const [novel, setNovel] = useState<NovelOption | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NovelOption[]>([]);
  const [sourceLanguage, setSourceLanguage] = useState("");
  const [targetLanguage, setTargetLanguage] = useState("");
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const prefetched = useRef(false);

  // Deep link: load the novel referenced by ?novel=<id>.
  useEffect(() => {
    if (!defaultNovelId || prefetched.current) return;
    prefetched.current = true;
    void fetch(`/api/novels/${defaultNovelId}`)
      .then((response) => response.json())
      .then((payload) => {
        if (payload?.success) {
          setNovel({ id: payload.data.id, title: payload.data.title, language: payload.data.language });
          setSourceLanguage(payload.data.language);
        }
      })
      .catch(() => undefined);
  }, [defaultNovelId]);

  // Debounced novel search (results are cleared from the input handler).
  useEffect(() => {
    if (!open || novel || query.trim().length < 2) return;
    const timer = setTimeout(() => {
      void fetch(`/api/novels?q=${encodeURIComponent(query.trim())}&pageSize=8`)
        .then((response) => response.json())
        .then((payload) => {
          if (payload?.success) {
            setResults(
              (payload.data.items as Array<{ id: string; title: string; language: string }>).map(
                (item) => ({ id: item.id, title: item.title, language: item.language }),
              ),
            );
          }
        })
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [query, open, novel]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!novel) return toast.error("Pick a novel first.");
    if (!sourceLanguage.trim() || !targetLanguage.trim()) {
      return toast.error("Both languages are required.");
    }
    if (sourceLanguage.trim().toLowerCase() === targetLanguage.trim().toLowerCase()) {
      return toast.error("Source and target languages must differ.");
    }

    setPending(true);
    try {
      const response = await fetch("/api/translations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          novelId: novel.id,
          sourceLanguage: sourceLanguage.trim(),
          targetLanguage: targetLanguage.trim(),
          ...(title.trim() ? { title: title.trim() } : {}),
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not start the translation.");
        return;
      }
      toast.success("Translation project created.");
      router.push(`/translate/${payload.data.id}`);
      router.refresh();
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" aria-hidden /> New translation
      </Button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 animate-fade-in-up lg:max-w-3xl"
    >
      <div className="mb-3 flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Languages className="h-4 w-4 text-[var(--primary)]" aria-hidden /> Start a translation
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => setOpen(false)}
          aria-label="Close"
        >
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="translation-novel">Novel</Label>
          {novel ? (
            <div className="mt-1.5 flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">{novel.title}</span>
              <button
                type="button"
                onClick={() => {
                  setNovel(null);
                  setSourceLanguage("");
                }}
                className="text-[var(--muted-foreground)] hover:text-foreground"
                aria-label="Clear selected novel"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]"
                aria-hidden
              />
              <Input
                id="translation-novel"
                value={query}
                onChange={(event) => {
                  const value = event.target.value;
                  setQuery(value);
                  if (value.trim().length < 2) setResults([]);
                }}
                placeholder="Search published novels…"
                className="pl-9"
                autoComplete="off"
              />
              {results.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] shadow-xl">
                  {results.map((option) => (
                    <li key={option.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setNovel(option);
                          setSourceLanguage(option.language);
                          setResults([]);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-[var(--surface)]"
                      >
                        <span className="truncate">{option.title}</span>
                        <span className="shrink-0 text-xs uppercase text-[var(--muted-foreground)]">
                          {option.language}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div>
          <Label htmlFor="translation-source">From</Label>
          <Input
            id="translation-source"
            list="nv-language-options"
            value={sourceLanguage}
            onChange={(event) => setSourceLanguage(event.target.value)}
            placeholder="en"
            className="mt-1.5"
            autoComplete="off"
          />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {sourceLanguage ? languageLabel(sourceLanguage) : "Source language code"}
          </p>
        </div>

        <div>
          <Label htmlFor="translation-target">To</Label>
          <Input
            id="translation-target"
            list="nv-language-options"
            value={targetLanguage}
            onChange={(event) => setTargetLanguage(event.target.value)}
            placeholder="es"
            className="mt-1.5"
            autoComplete="off"
          />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {targetLanguage ? languageLabel(targetLanguage) : "Target language code"}
          </p>
        </div>

        <div className="sm:col-span-2">
          <Label htmlFor="translation-title">Project title (optional)</Label>
          <Input
            id="translation-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={'Defaults to "<Language> translation"'}
            className="mt-1.5"
            maxLength={200}
          />
        </div>
      </div>

      <datalist id="nv-language-options">
        {COMMON_LANGUAGES.map((code) => (
          <option key={code} value={code}>
            {languageLabel(code)}
          </option>
        ))}
      </datalist>

      <div className="mt-4 flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create translation"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
