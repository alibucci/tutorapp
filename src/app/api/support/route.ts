import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canEmail, sendEmail, siteUrl } from "@/lib/email";
import { LIMIT, readJson } from "@/lib/http";
import { getTutor, listSupportMessages, saveSupportMessage } from "@/lib/store";
import { SUPPORT_KINDS, mayWrite, readSupportMessage, type SupportMessage } from "@/lib/support";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * "Write to us" (support.ts): a signed-in tutor's message to the aloudli
 * team. Saved first - the admin page is the inbox - then, only where the
 * server names a team address (SUPPORT_INBOX), mailed there too. A failed
 * mail loses nothing.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== "tutor") {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  const parsed = await readJson<unknown>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const read = readSupportMessage(parsed);
  if ("error" in read) return NextResponse.json({ error: read.error }, { status: 400 });

  const now = new Date();
  if (!mayWrite(await listSupportMessages(session.id), now)) {
    return NextResponse.json({ error: "That is a lot of messages in one hour - try again a little later." }, { status: 429 });
  }

  const message: SupportMessage = { id: randomUUID(), tutorId: session.id, ...read, createdAt: now.toISOString() };
  await saveSupportMessage(message);

  const tutor = await getTutor(session.id);
  // Where the team answers: the tutor's confirmed address, never the login.
  const confirmed = tutor?.noticeEmail?.confirmedAt ? tutor.noticeEmail.address : undefined;
  const inbox = process.env.SUPPORT_INBOX?.trim();
  if (inbox && canEmail()) {
    const kind = SUPPORT_KINDS.find((k) => k.id === message.kind)!.label;
    const replyTo = confirmed ?? "no confirmed email";
    const lines = [`${kind} - from ${tutor?.name ?? session.name} (${replyTo})`, message.page ? `Screen: ${message.page}` : "", "", message.text, "", `${siteUrl()}/admin`];
    await sendEmail({
      to: inbox,
      subject: `Write to us: ${kind}`,
      text: lines.join("\n"),
      html: lines.map((l) => (l ? `<p>${escape(l)}</p>` : "")).join(""),
    });
  }

  return NextResponse.json({ ok: true, replyTo: confirmed ?? null });
}
