"use client";

import { useEffect } from "react";

/** Registers the service worker (production-only). No-op when unsupported. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Registration failure is non-fatal; the app works without PWA.
    });
  }, []);
  return null;
}
