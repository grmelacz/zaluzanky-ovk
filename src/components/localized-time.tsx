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
    if (iso)
      setValue(
        new Intl.DateTimeFormat(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(iso)),
      );
  }, [iso]);
  return (
    <time dateTime={iso ?? undefined} suppressHydrationWarning>
      {value}
    </time>
  );
}
