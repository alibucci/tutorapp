/** Help (UI/UX V2): one column - the Help Center, or one topic with its way back. */
export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[56rem]">{children}</div>;
}
