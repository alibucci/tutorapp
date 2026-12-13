import Link from "next/link";
import { lessonFor } from "@/lib/access";
import { getLesson, getStudent } from "@/lib/store";
import type { Lesson } from "@/lib/types";

/**
 * Going through a group's parent messages one child at a time (UI/UX V2,
 * group lesson results 5): where this child is in the list, and the previous
 * and next child. Each message is still checked, edited and copied on its
 * own child's page; copying is not sending, and nothing goes out from here.
 */
export async function ParentWalk({ lesson }: { lesson: Lesson }) {
  if (!lesson.groupId) return null;
  const group = await lessonFor(lesson.groupId);
  if (!group || group.lesson.kind !== "group") return null;
  const children = (await Promise.all((group.lesson.groupLessonIds ?? []).map((id) => getLesson(id)))).filter(
    (l): l is Lesson => Boolean(l?.parentMessage),
  );
  const at = children.findIndex((l) => l.id === lesson.id);
  if (at < 0) return null;
  const nameOf = async (l: Lesson | undefined) => (l ? ((await getStudent(l.studentId))?.name.split(/\s+/)[0] ?? "the next child") : "");
  const [prevName, nextName] = await Promise.all([nameOf(children[at - 1]), nameOf(children[at + 1])]);
  const href = (l: Lesson) => `/lesson/${l.id}/review?walk=1#parent`;
  const left = children.filter((l) => !l.parentMessage?.copiedAt).length;
  return (
    <nav className="card card-pad v2-walk" aria-label="Parent messages, one by one">
      <div className="min-w-0">
        <p className="t-eyebrow">
          Parent message {at + 1} of {children.length}
        </p>
        <p className="t-caption t-muted">
          {left === 0 ? "All copied." : `${left} not copied yet.`} Copying is not sending: you send each one in WeChat.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {children[at - 1] && (
          <Link href={href(children[at - 1])} className="btn btn-ghost btn-sm">
            ← {prevName}
          </Link>
        )}
        {children[at + 1] ? (
          <Link href={href(children[at + 1])} className="btn btn-primary btn-sm">
            Next: {nextName} →
          </Link>
        ) : (
          <Link href={`/lesson/${group.lesson.id}/group`} className="btn btn-primary btn-sm">
            Back to the group
          </Link>
        )}
      </div>
    </nav>
  );
}
