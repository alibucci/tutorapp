import { supportWechat } from "@/lib/billingCopy";
import { familyCard } from "@/lib/billingService";

/**
 * The parent's trial and payment card (E3), on the parent's page only - never
 * in the child's view. Nothing to pay here: it says the price, the time left
 * and who to contact. Seeing it is written down once per milestone (E2).
 */
export async function FamilyBillingCard({ studentId }: { studentId: string }) {
  const notice = await familyCard(studentId);
  if (!notice) return null;
  const wechat = supportWechat();
  return (
    <section
      className={`card card-pad stack-sm ${notice.tone === "warn" ? "v2-bill-warn" : notice.tone === "info" ? "v2-bill-info" : ""}`}
      aria-labelledby="bill-title"
    >
      <h2 id="bill-title" className="t-subtitle">
        {notice.title}
      </h2>
      {notice.lines.map((line, i) => (
        <p key={i} className="t-body">
          {line}
        </p>
      ))}
      {notice.offer && (
        <p className="t-small">
          {wechat ? (
            <>
              To continue, add Aloudli support on WeChat: <strong className="v2-bill-id">{wechat}</strong>. They will tell you how to
              pay.
            </>
          ) : (
            <>To continue, contact Aloudli support on WeChat; your tutor can pass you the contact.</>
          )}{" "}
          Pay Aloudli only, never the tutor. Nothing is charged automatically.
        </p>
      )}
    </section>
  );
}
