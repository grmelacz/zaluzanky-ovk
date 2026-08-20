"use client";

import { useEffect, useState } from "react";

export function LocalizedTime({
  iso,
  fallback = "—",
}: {
  iso: string | null;
  fallback?: string;
}) {
  const [value, setValue] = useState(fallback);
  useEffect(() => {
    if (iso) setValue(formatLocalizedAdminTime(iso));
  }, [iso]);
  return (
    <time dateTime={iso ?? undefined} suppressHydrationWarning>
      {value}
    </time>
  );
}

export function formatLocalizedAdminTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("cs-CZ", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("day")}.${value("month")}.${value("year")} ${value("hour")}:${value("minute")}`;
}
