/**
 * FF-003 / FF-014 / F01-T14 profile pictures: fictional records only.
 *
 * Covered: a photo is a JPEG of a sensible size with its EXIF (place,
 * camera), XMP and comments stripped before it is stored, and anything else
 * is refused; a drawn face accepts only our own choices; a learner's photo
 * needs STUDENT_PHOTOS_TUTORS (off by default) and the guardian's consent
 * confirmed, and records who confirmed; replace, remove and the learner's
 * deletion leave no file behind; a stored photo shows as initials while
 * photos are closed.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/avatars.test.mjs
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-avatars-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const { cleanJpeg } = await import("../src/lib/jpegClean.ts");
const { cleanDrawnLook, faceOf, PRESET_LOOKS } = await import("../src/lib/avatarLook.ts");
const avatars = await import("../src/lib/avatars.ts");
const { deleteStudentForever } = await import("../src/lib/deleteRun.ts");

const AVATARS = path.join(ROOT, "data", "avatars");
const files = () => (existsSync(AVATARS) ? readdirSync(AVATARS) : []);

afterEach(() => {
  delete process.env.STUDENT_PHOTOS_TUTORS;
});

const seg = (marker, body) => {
  const b = Buffer.from(body);
  return Buffer.concat([Buffer.from([0xff, marker, (b.length + 2) >> 8, (b.length + 2) & 0xff]), b]);
};
/** A JPEG's marker structure (not a decodable picture): what the cleaner reads. */
function jpeg({ width = 128, height = 128, exif = true } = {}) {
  const sof = Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      seg(0xe0, Buffer.concat([Buffer.from("JFIF\0"), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])])),
      ...(exif ? [seg(0xe1, "Exif\0\0GPS-SECRET-PLACE camera-model"), seg(0xed, "Photoshop IPTC-SECRET"), seg(0xfe, "COMMENT-SECRET")] : []),
      seg(0xdb, Buffer.alloc(65, 1)),
      seg(0xc0, sof),
      seg(0xc4, Buffer.alloc(20, 2)),
      seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
      Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]),
      Buffer.from([0xff, 0xd9]),
      Buffer.from("TRAILING-SECRET"),
    ]),
  );
}

test("a photo is kept without its place, camera, comments or trailing data", () => {
  const clean = cleanJpeg(jpeg());
  assert.equal(clean.ok, true);
  assert.equal(clean.width, 128);
  const text = Buffer.from(clean.bytes).toString("latin1");
  for (const secret of ["GPS-SECRET", "IPTC-SECRET", "COMMENT-SECRET", "TRAILING-SECRET", "Exif"]) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes("JFIF"), "the plain JFIF header stays");
  assert.deepEqual([...clean.bytes.slice(-2)], [0xff, 0xd9]);
  assert.equal(cleanJpeg(clean.bytes).ok, true, "cleaning twice is stable");
});

test("anything but a sensible JPEG is refused", () => {
  assert.equal(cleanJpeg(new Uint8Array(Buffer.from("\x89PNG\r\n\x1a\n...."))).ok, false, "a PNG");
  assert.equal(cleanJpeg(new Uint8Array(Buffer.from("<svg onload=alert(1)>"))).ok, false, "markup");
  assert.equal(cleanJpeg(jpeg().slice(0, 60)).ok, false, "cut short");
  assert.match(cleanJpeg(jpeg({ width: 32, height: 32 })).error, /too small/);
  assert.equal(cleanJpeg(jpeg({ width: 4000, height: 3000 })).ok, false, "too many pixels for a profile picture");
  assert.match(cleanJpeg(new Uint8Array(700_000)).error, /too large/);
});

test("a drawn face takes only our own choices", () => {
  assert.deepEqual(cleanDrawnLook(PRESET_LOOKS[2]), PRESET_LOOKS[2]);
  assert.equal(cleanDrawnLook({ ...PRESET_LOOKS[0], skin: 9 }), null);
  assert.equal(cleanDrawnLook({ ...PRESET_LOOKS[0], hair: "<script>" }), null);
  assert.equal(cleanDrawnLook({ ...PRESET_LOOKS[0], kind: "photo" }), null);
  assert.equal(cleanDrawnLook({ ...PRESET_LOOKS[0], glasses: "yes" }), null);
});

test("a learner's photo: closed by default, then only with the guardian's consent, recorded", async () => {
  const tutor = await store.createTutor({ email: "faces@example.test", name: "Tutor F", passwordHash: "x" });
  const kid = await store.createStudent("Fictional Kid", tutor.id);

  let r = await avatars.setStudentPhoto(kid, tutor.id, jpeg(), true);
  assert.equal(r.status, 404, "closed: as if the door did not exist");
  assert.equal(files().length, 0);

  process.env.STUDENT_PHOTOS_TUTORS = tutor.id;
  r = await avatars.setStudentPhoto(kid, tutor.id, jpeg(), false);
  assert.equal(r.status, 400);
  assert.match(r.error, /guardian agreed/);
  assert.equal(files().length, 0);

  r = await avatars.setStudentPhoto(kid, tutor.id, jpeg(), true);
  assert.equal(r.ok, true);
  let saved = await store.getStudent(kid.id);
  assert.equal(saved.avatar.kind, "photo");
  assert.equal(saved.avatar.consent.by, tutor.id);
  assert.deepEqual(files(), [saved.avatar.file]);
  assert.ok(!readFileSync(path.join(AVATARS, saved.avatar.file), "latin1").includes("GPS-SECRET"), "stored cleaned");

  // Shown as a photo only while photos are open.
  assert.ok(faceOf("student", saved, true).photo?.startsWith(`/api/avatar/student/${kid.id}?v=`));
  assert.deepEqual(faceOf("student", saved, false), { name: "Fictional Kid" });

  // Replace: the old file goes.
  const first = saved.avatar.file;
  await avatars.setStudentPhoto(saved, tutor.id, jpeg({ width: 256, height: 256 }), true);
  saved = await store.getStudent(kid.id);
  assert.notEqual(saved.avatar.file, first);
  assert.deepEqual(files(), [saved.avatar.file]);

  // A drawn face instead: the photo file goes.
  await avatars.setStudentLook(saved, PRESET_LOOKS[1]);
  saved = await store.getStudent(kid.id);
  assert.deepEqual(saved.avatar, PRESET_LOOKS[1]);
  assert.deepEqual(files(), []);

  // Back to initials.
  await avatars.setStudentLook(saved, null);
  assert.equal((await store.getStudent(kid.id)).avatar, undefined);
});

test("a tutor's own photo needs no learner rules; deleting a learner deletes their photo", async () => {
  const tutor = await store.createTutor({ email: "faces2@example.test", name: "Tutor G", passwordHash: "x" });
  let r = await avatars.setTutorPhoto(tutor.id, jpeg());
  assert.equal(r.ok, true, "no STUDENT_PHOTOS_TUTORS needed for one's own picture");
  const mine = (await store.getTutor(tutor.id)).avatar;
  assert.equal(mine.kind, "photo");
  assert.equal(mine.consent, undefined);
  r = await avatars.setTutorPhoto(tutor.id, new Uint8Array(Buffer.from("not a photo")));
  assert.equal(r.status, 400);
  assert.equal((await store.getTutor(tutor.id)).avatar.file, mine.file, "a refused upload changes nothing");
  await avatars.setTutorLook(tutor.id, null);
  assert.ok(!files().includes(mine.file));

  process.env.STUDENT_PHOTOS_TUTORS = tutor.id;
  const kid = await store.createStudent("Fictional Leaver", tutor.id);
  await avatars.setStudentPhoto(kid, tutor.id, jpeg(), true);
  assert.equal(files().filter((f) => f.startsWith(kid.id)).length, 1);
  await deleteStudentForever(await store.getStudent(kid.id), { role: "tutor", id: tutor.id, name: "Tutor G" });
  assert.equal(files().filter((f) => f.startsWith(kid.id)).length, 0, "nothing left behind");
});
