"use client";

import { useRouter } from "next/navigation";
import { GroupForm } from "@/components/GroupsManager";
import type { StudentGroup } from "@/lib/types";

/** The Settings tab of a group's page: the same form that made it, saved in place. */
export function GroupSettings({ group, students }: { group: StudentGroup; students: { id: string; name: string }[] }) {
  const router = useRouter();
  return <GroupForm group={group} students={students} onDone={() => router.refresh()} />;
}
