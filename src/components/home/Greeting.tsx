"use client";

import { useClientNow } from "@/lib/useClientNow";

const DATE = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });

function partOfDay(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * The date and greeting at the top of Home, in the tutor's own time: the
 * server's clock is in another time zone. Before it mounts, a plain hello.
 */
export function Greeting({ name }: { name: string }) {
  const now = useClientNow();
  const first = name.trim().split(/\s+/)[0] || name;
  return (
    <>
      <p className="t-eyebrow" suppressHydrationWarning>
        {now ? DATE.format(now) : " "}
      </p>
      <h1 className="t-display mt-2">
        {now ? partOfDay(now.getHours()) : "Hello"}, {first}.
      </h1>
    </>
  );
}
