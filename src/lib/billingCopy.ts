import { daysLeft, type Access, type BillingRecord } from "./billing";

/**
 * What the family and the tutor read about the trial (E2/E3). One place, so
 * the price on every notice is the learner's own quote and cannot drift.
 */

/** Aloudli support's WeChat ID for parents, set on the server; never in code. */
export function supportWechat(): string | null {
  return (process.env.SUPPORT_WECHAT ?? "").trim() || null;
}

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "Asia/Shanghai" });
const day = (iso: string) => DAY_MONTH.format(new Date(iso));
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export type FamilyNotice = {
  tone: "quiet" | "info" | "warn";
  title: string;
  lines: string[];
  /** The offer and how to pay, shown from Day 11 and after the trial. */
  offer: boolean;
};

/** The parent's card, or null when there is nothing to say. Never in the child's view. */
export function familyNotice(record: BillingRecord, access: Access, now: number): FamilyNotice | null {
  const price = `¥${record.offer.priceCny} per child per month`;
  switch (access.state) {
    case "waiting":
      return null;
    case "trial": {
      const left = daysLeft(access.endsAt, now);
      const soon = now >= Date.parse(access.remindFrom);
      return {
        tone: soon ? "info" : "quiet",
        title: `Free trial: ${days(left)} left`,
        lines: soon
          ? [`The free trial ends on ${day(access.endsAt)}. To keep lessons, homework and progress going after that: ${price}.`]
          : [`The free trial ends on ${day(access.endsAt)}.`],
        offer: soon,
      };
    }
    case "grace":
      return {
        tone: "warn",
        title: "The free trial has ended",
        lines: [`The service is ${price}. New homework and lesson updates pause on ${day(access.pausesAt)} unless payment is confirmed.`],
        offer: true,
      };
    case "paused":
      return {
        tone: "warn",
        title: access.why === "operator" ? "Paused by Aloudli support" : "New homework and lesson updates are paused",
        lines:
          access.why === "operator"
            ? ["Aloudli support paused this account. Contact them to find out more."]
            : [`What is already here stays here. The service is ${price}.`],
        offer: access.why !== "operator",
      };
    case "paid":
      return { tone: "quiet", title: `Paid until ${day(access.paidThrough)}`, lines: [], offer: false };
  }
}

/** The tutor's line on the learner's page: what is coming, never a sales pitch. */
export function tutorNotice(access: Access, now: number): { tone: "info" | "warn"; text: string } | null {
  switch (access.state) {
    case "trial":
      return now >= Date.parse(access.remindFrom)
        ? {
            tone: "info",
            text: `Free trial ends on ${day(access.endsAt)} (${days(daysLeft(access.endsAt, now))} left). Please remind the family briefly; Aloudli support handles payment.`,
          }
        : null;
    case "grace":
      return { tone: "warn", text: `Free trial ended. New homework and lesson processing pause on ${day(access.pausesAt)} unless the family pays Aloudli.` };
    case "paused":
      return {
        tone: "warn",
        text:
          access.why === "operator"
            ? "Paused by Aloudli support: new homework and lesson processing are off for this learner."
            : "Paused: the family has not paid yet. You can still teach and record; processing waits until Aloudli confirms payment.",
      };
    default:
      return null;
  }
}
