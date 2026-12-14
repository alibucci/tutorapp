import Link from "next/link";
import { notFound } from "next/navigation";
import { HomeworkGame } from "@/components/HomeworkGame";
import { homeworkFor, homeworkUnavailable } from "@/lib/access";
import type { HomeworkUnavailable } from "@/lib/accessRules";
import { cardById, storyStyle } from "@/lib/christianity";
import { forChildGame } from "@/lib/familyView";
import { fromSent, styleFor } from "@/lib/gameStyles";
import { homeworkDone, homeworkImageUrl } from "@/lib/homework";
import { canScoreVoice } from "@/lib/pronounce";
import { hasVoiceConsent, mayScoreVoice } from "@/lib/voice";

/** One homework, for whichever way the child got in. */
export async function QuestPage({
  lessonId,
  linkKey,
  backHref,
  embedded,
}: {
  lessonId: string;
  linkKey?: string;
  backHref: string;
  /** Inside the tutor's review page (FF-013): the tutor's preview only. */
  embedded?: boolean;
}) {
  const found = await homeworkFor(lessonId, linkKey ?? null);
  // The child's own homework that is not open right now gets a kind word,
  // not "not found" (F15-T02). Anyone else still gets nothing.
  if (!found) {
    const why = await homeworkUnavailable(lessonId, linkKey ?? null);
    if (why) return <Unavailable why={why} backHref={backHref} />;
  }
  const homework = found?.lesson.homework;
  // Homework is games, a picture, or both - but it has to be something.
  // The parent's link sees finished homework on the parent's page; the game
  // itself is the child's (and the tutor's preview).
  if (!found || !homework || found.viewer === "parent") notFound();
  if (!homework.imageFile && !homework.exercises?.length) notFound();
  // A story whose card is not approved is for the tutor's preview only.
  const programme = found.lesson.module;
  const card = programme ? cardById(programme.storyId) : undefined;
  if (programme && !found.tutor && !card?.approved) notFound();
  // As it was sent; before that, as it would be sent now. A Bible story keeps
  // the colours but not the theme's words.
  const look = homework.style ? fromSent(homework.style) : styleFor(found.student);
  const style = card ? storyStyle(look, card) : look;
  // The game runs in the browser: it is handed only what playing needs
  // (familyView.ts), for the child and for the tutor's preview alike.
  const game = forChildGame(homework);

  return (
    <HomeworkGame
      lessonId={lessonId}
      imageSrc={homeworkImageUrl(found.lesson, linkKey) ?? undefined}
      focus={homework.focus}
      style={style}
      linkKey={linkKey}
      backHref={backHref}
      answered={homework.answers}
      exercises={game.exercises}
      read={homework.read}
      sentAt={homework.sentAt}
      // Only the tutor's words and the video's link: never more of the book or video (D34).
      reading={
        homework.reading && {
          kind: homework.reading.kind,
          title: homework.reading.title,
          part: homework.reading.part,
          note: homework.reading.note,
          url: homework.reading.url,
          done: Boolean(homework.reading.doneAt),
        }
      }
      finished={homeworkDone(homework)}
      results={game.results}
      // A tutor is looking at the child's screen, not doing the homework.
      preview={found.tutor}
      embedded={embedded && found.tutor}
      voiceCheck={{
        offered: canScoreVoice() && mayScoreVoice(found.student),
        agreed: hasVoiceConsent(found.student),
      }}
    />
  );
}

const UNAVAILABLE: Record<HomeworkUnavailable, string> = {
  taken_back: "Your tutor has taken this homework back for now. It will be on your page again when it is ready.",
  put_away: "Your tutor has put this practice away, so there is nothing to do here.",
  not_ready: "This homework is not ready yet. It will be on your page when your tutor sends it.",
};

/** Homework the child cannot open right now, and why - never a dead end. */
function Unavailable({ why, backHref }: { why: HomeworkUnavailable; backHref: string }) {
  return (
    <div className="stack-lg">
      <p className="empty">{UNAVAILABLE[why]}</p>
      <Link href={backHref} className="btn btn-soft">
        Back
      </Link>
    </div>
  );
}
