import { kidFont } from "@/lib/fonts";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Homework preview",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

/**
 * Pages shown inside the tutor's own pages (FF-013): the child's screen as
 * the child sees it, with no header or navigation of its own - the page
 * around the frame has those.
 */
export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`ui-fam ${kidFont.variable}`}>
      <main data-density="comfortable" className="flex-1">
        {children}
      </main>
    </div>
  );
}
