import { getFamilySession, getSession } from "./auth";
import type { DrawnLook, PhotoLook } from "./avatarLook";
import { cleanJpeg } from "./jpegClean";
import { deleteAvatarPhoto, getStudent, getTutor, readAvatarPhoto, saveAvatarPhoto, updateStudent, updateTutor } from "./store";
import { canOpenTutorRecord } from "./tenantDoors";
import { studentPhotosOpenTo } from "./tutorList";
import type { Student } from "./types";

/**
 * Setting and serving profile faces (FF-003, FF-014, F01-T14).
 *
 * A drawn face or initials is open to every tutor, for themselves and their
 * learners. A tutor's own photo is their own image: no extra rule. A
 * learner's photo needs both STUDENT_PHOTOS_TUTORS (off until the child-data
 * requirements are checked) and the tutor's confirmation, at that moment,
 * that the guardian agreed; who confirmed and when is kept with it. Photos
 * are cleaned of their metadata before they are stored, served only to who
 * may see them, and deleted on replace, remove and the learner's deletion.
 * Nothing is sent to any outside service.
 */

export type AvatarResult = { ok: true } | { ok: false; status: number; error: string };

const NOT_FOUND: AvatarResult = { ok: false, status: 404, error: "Not found." };

function oldPhoto(look: { kind: string; file?: string } | undefined): string | undefined {
  return look?.kind === "photo" ? look.file : undefined;
}

/** A tutor's own drawn face, or back to initials (null). */
export async function setTutorLook(tutorId: string, look: DrawnLook | null): Promise<AvatarResult> {
  const before = await getTutor(tutorId);
  if (!before) return NOT_FOUND;
  await updateTutor(tutorId, () => ({ avatar: look ?? undefined }));
  await deleteAvatarPhoto(oldPhoto(before.avatar));
  return { ok: true };
}

/** A tutor's own photo: theirs to add, replace or remove. */
export async function setTutorPhoto(tutorId: string, bytes: Uint8Array): Promise<AvatarResult> {
  const before = await getTutor(tutorId);
  if (!before) return NOT_FOUND;
  const clean = cleanJpeg(bytes);
  if (!clean.ok) return { ok: false, status: 400, error: clean.error };
  const file = await saveAvatarPhoto(tutorId, clean.bytes);
  const look: PhotoLook = { kind: "photo", file, at: new Date().toISOString() };
  await updateTutor(tutorId, () => ({ avatar: look }));
  await deleteAvatarPhoto(oldPhoto(before.avatar));
  return { ok: true };
}

/** A learner's drawn face, or back to initials (null). */
export async function setStudentLook(student: Student, look: DrawnLook | null): Promise<AvatarResult> {
  await updateStudent(student.id, () => ({ avatar: look ?? undefined }));
  await deleteAvatarPhoto(oldPhoto(student.avatar));
  return { ok: true };
}

/** A learner's photo: only where photos are open, and only with the guardian's permission confirmed now. */
export async function setStudentPhoto(
  student: Student,
  by: string,
  bytes: Uint8Array,
  consent: boolean,
): Promise<AvatarResult> {
  if (!(await studentPhotosOpenTo(student.tutorId))) return NOT_FOUND;
  if (!consent) {
    return { ok: false, status: 400, error: "Confirm that the parent or guardian agreed to a photo first." };
  }
  const clean = cleanJpeg(bytes);
  if (!clean.ok) return { ok: false, status: 400, error: clean.error };
  const file = await saveAvatarPhoto(student.id, clean.bytes);
  const at = new Date().toISOString();
  await updateStudent(student.id, () => ({ avatar: { kind: "photo", file, at, consent: { by, at } } }));
  await deleteAvatarPhoto(oldPhoto(student.avatar));
  return { ok: true };
}

/**
 * The photo's bytes for whoever asks, when they may see it: a tutor's photo
 * to that tutor (and the superadmin); a learner's to their tutor (and the
 * superadmin) and to their family signed in - and only while photos are
 * open for that tutor. Everyone else: null, the same as no photo at all.
 */
export async function avatarPhotoFor(kind: "tutor" | "student", id: string): Promise<Buffer | null> {
  if (kind === "tutor") {
    const session = await getSession();
    if (!session || (session.role !== "admin" && session.id !== id)) return null;
    const tutor = await getTutor(id);
    return tutor?.avatar?.kind === "photo" ? readAvatarPhoto(tutor.avatar.file) : null;
  }
  const student = await getStudent(id);
  if (!student || student.avatar?.kind !== "photo") return null;
  const session = await getSession();
  const allowed = session
    ? canOpenTutorRecord(session, student.tutorId)
    : (await getFamilySession())?.id === student.id;
  if (!allowed || !(await studentPhotosOpenTo(student.tutorId))) return null;
  return readAvatarPhoto(student.avatar.file);
}
