"use client";

import { Analytics } from "@vercel/analytics/next";

export function PublicAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => {
        const path = new URL(event.url, window.location.origin).pathname;
        return /^\/(dashboard|auth)(\/|$)/.test(path) ? null : event;
      }}
    />
  );
}
