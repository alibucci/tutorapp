import { discoverMaterials, learnerContext, type LessonHit, type NextLessonTarget, type ResourceHit } from "../resourceDiscovery";

/** What a Copilot turn found (FF-008): the app's own search, shown under the answer. */
export type FoundMaterials = {
  topic: string;
  resources: ResourceHit[];
  lessons: LessonHit[];
  next?: Pick<NextLessonTarget, "planId" | "cardId" | "topic">;
};

const SHOWN = 4;

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The Copilot's "find materials" (FF-008): the model only names the topic;
 * this searches the tutor's own resources, their agency's shared ones and
 * their lessons for this learner, exactly as Resources does. The reply line
 * names no resource - titles stay in the result shown under it, so they are
 * never sent back to the model with the chat's history.
 */
export async function findMaterials(
  tutorId: string,
  studentId: string,
  topic: string,
): Promise<{ say: string; materials?: FoundMaterials }> {
  const learner = await learnerContext(tutorId, studentId);
  if (!learner) return { say: "I could not find this student's records just now." };
  const found = await discoverMaterials(tutorId, {
    text: topic,
    ...(learner.level && { level: learner.level }),
    ...(learner.age && { age: learner.age }),
    scope: learner.scope,
  });
  const resources = found.resources.slice(0, SHOWN);
  const lessons = found.lessons.slice(0, SHOWN);
  if (!resources.length && !lessons.length) {
    return {
      say: `Nothing in your resources or lessons matches "${topic}". Try other words, or add a resource on Resources.`,
    };
  }
  const parts = [resources.length && count(resources.length, "resource", "resources"), lessons.length && count(lessons.length, "lesson", "lessons")].filter(Boolean);
  return {
    say: `I found ${parts.join(" and ")} for "${topic}" in your own materials. ${resources.length + lessons.length === 1 ? "It is listed below with why it came up." : "They are listed below with why each came up."}`,
    materials: {
      topic,
      resources,
      lessons,
      ...(learner.next && { next: { planId: learner.next.planId, cardId: learner.next.cardId, topic: learner.next.topic } }),
    },
  };
}
