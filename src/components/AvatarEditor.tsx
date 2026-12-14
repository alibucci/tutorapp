"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AvatarFace } from "@/components/AvatarFace";
import { FaceIcon } from "@/components/ui";
import { api } from "@/lib/api";
import {
  BACKGROUNDS,
  HAIR_COLOURS,
  HAIR_LABELS,
  HAIR_STYLES,
  PRESET_LOOKS,
  SKIN_TONES,
  type DrawnLook,
  type Face,
} from "@/lib/avatarLook";

type Draft = { kind: "drawn"; look: DrawnLook } | { kind: "photo"; blob: Blob; url: string } | { kind: "initials" };

/** Side of the square JPEG the page makes: sharp on a large header, small to keep. */
const PHOTO_SIDE = 384;

/**
 * Changing a face (FF-003, FF-014): a drawn face from ready ones or by hand,
 * a photo from a file or the camera, or back to initials. The camera opens
 * only when asked. A photo is cropped square and redrawn as a fresh JPEG
 * here, so the file's own metadata (place, camera) never leaves the device;
 * the server checks and cleans it again.
 *
 * `photos`: null when photos are not offered here. For a learner,
 * `needsConsent` asks the tutor to confirm the guardian's permission first.
 */
export function AvatarEditor({
  endpoint,
  name,
  face,
  photos,
  frameClass,
  label,
}: {
  endpoint: string;
  name: string;
  face: Face;
  photos: { needsConsent: boolean } | null;
  /** The avatar's own frame on the page, which opens the editor. */
  frameClass: string;
  label: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [draft, setDraft] = useState<Draft>(face.look ? { kind: "drawn", look: face.look } : { kind: "initials" });
  const [consent, setConsent] = useState(false);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = name.trim().split(/\s+/)[0] || name;
  const titleId = useId();
  const photoLocked = Boolean(photos?.needsConsent && !consent);

  const stopCamera = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera(false);
  };
  useEffect(() => stopCamera, []);
  useEffect(() => {
    // A blob address is let go once the draft moves on.
    return () => {
      if (draft.kind === "photo") URL.revokeObjectURL(draft.url);
    };
  }, [draft]);

  function open() {
    setDraft(face.look ? { kind: "drawn", look: face.look } : { kind: "initials" });
    setError(null);
    setConsent(false);
    dialog.current?.showModal();
  }

  function close() {
    stopCamera();
    dialog.current?.close();
  }

  const look: DrawnLook = draft.kind === "drawn" ? draft.look : PRESET_LOOKS[0];
  const change = (patch: Partial<DrawnLook>) => setDraft({ kind: "drawn", look: { ...look, ...patch } });

  /** Any picture the browser can draw, cropped to a square, as a fresh JPEG. */
  async function square(source: CanvasImageSource, w: number, h: number) {
    const side = Math.min(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_SIDE;
    canvas.height = PHOTO_SIDE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) throw new Error("no blob");
    setDraft({ kind: "photo", blob, url: URL.createObjectURL(blob) });
  }

  async function fromFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
      setError("That file cannot be used. Choose a JPEG, PNG or WebP photo under 15 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (Math.min(img.naturalWidth, img.naturalHeight) < 64) {
        setError("That photo is too small. Use a larger one.");
        return;
      }
      await square(img, img.naturalWidth, img.naturalHeight);
    } catch {
      setError("That file could not be read as a picture. Try another one.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function startCamera() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot use the camera here. Upload a photo instead.");
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      setCamera(true);
      requestAnimationFrame(() => {
        if (video.current && stream.current) {
          video.current.srcObject = stream.current;
          void video.current.play();
        }
      });
    } catch {
      stopCamera();
      setError("The camera could not be opened. Allow it in the browser's settings, or upload a photo instead.");
    }
  }

  async function capture() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    await square(v, v.videoWidth, v.videoHeight);
    stopCamera();
  }

  async function save() {
    setBusy(true);
    setError(null);
    let result;
    if (draft.kind === "photo") {
      const form = new FormData();
      form.append("photo", new File([draft.blob], "photo.jpg", { type: "image/jpeg" }));
      if (photos?.needsConsent && consent) form.append("consent", "yes");
      result = await api(endpoint, { method: "POST", body: form });
    } else {
      result = await api(endpoint, { method: "PUT", json: { look: draft.kind === "drawn" ? draft.look : null } });
    }
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    close();
    router.refresh();
  }

  const preview: Face =
    draft.kind === "drawn" ? { name, look: draft.look } : draft.kind === "photo" ? { name, photo: draft.url } : { name };

  return (
    <>
      <button type="button" className="v2-face-button" onClick={open} aria-label={label} title={label}>
        <FaceIcon face={face} className={frameClass} />
        <span className="v2-face-pen" aria-hidden>
          ✎
        </span>
      </button>
      <dialog ref={dialog} className="v2-face-dialog" aria-labelledby={titleId} onClose={stopCamera}>
        <div className="stack">
          <div className="flex items-center gap-4">
            <FaceIcon face={preview} className="v2-face-preview" />
            <div className="min-w-0">
              <h2 id={titleId} className="t-subtitle">
                {label}
              </h2>
              <p className="t-small t-muted">
                {draft.kind === "initials" ? "Initials" : draft.kind === "drawn" ? "Illustrated face" : "Photo, not saved yet"}
              </p>
            </div>
          </div>

          <div role="group" aria-labelledby={`${titleId}-drawn`} className="v2-face-group stack-sm">
            <p id={`${titleId}-drawn`} className="t-eyebrow">
              Illustrated faces
            </p>
            <div className="v2-face-presets">
              {PRESET_LOOKS.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  className="v2-face-preset"
                  aria-label={`Face ${i + 1}`}
                  aria-pressed={draft.kind === "drawn" && JSON.stringify(draft.look) === JSON.stringify(p)}
                  onClick={() => setDraft({ kind: "drawn", look: p })}
                >
                  <AvatarFace look={p} />
                </button>
              ))}
            </div>
            <details>
              <summary className="cursor-pointer t-small font-semibold">Change the face by hand</summary>
              <div className="stack-sm mt-3">
                <Swatches label="Skin tone" colours={SKIN_TONES} value={draft.kind === "drawn" ? look.skin : -1} onPick={(skin) => change({ skin })} />
                <label className="t-small flex flex-wrap items-center gap-2">
                  <span className="w-24">Hair</span>
                  <select className="field v2-face-select" value={draft.kind === "drawn" ? look.hair : ""} onChange={(e) => change({ hair: e.target.value as DrawnLook["hair"] })}>
                    {draft.kind !== "drawn" && <option value="">Choose</option>}
                    {HAIR_STYLES.map((h) => (
                      <option key={h} value={h}>
                        {HAIR_LABELS[h]}
                      </option>
                    ))}
                  </select>
                </label>
                <Swatches label="Hair colour" colours={HAIR_COLOURS} value={draft.kind === "drawn" ? look.hairColour : -1} onPick={(hairColour) => change({ hairColour })} />
                <Swatches label="Background" colours={BACKGROUNDS} value={draft.kind === "drawn" ? look.background : -1} onPick={(background) => change({ background })} />
                <label className="t-small flex items-center gap-2">
                  <input type="checkbox" checked={draft.kind === "drawn" && look.glasses} onChange={(e) => change({ glasses: e.target.checked })} />
                  Glasses
                </label>
              </div>
            </details>
          </div>

          {photos && (
            <div role="group" aria-labelledby={`${titleId}-photo`} className="v2-face-group stack-sm">
              <p id={`${titleId}-photo`} className="t-eyebrow">
                Photo
              </p>
              {photos.needsConsent && (
                <label className="t-small flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span>
                    {first}&rsquo;s parent or guardian agreed to a photo of {first} being kept in Aloudli. It is seen only by you and{" "}
                    {first}&rsquo;s family, and you can remove it at any time.
                  </span>
                </label>
              )}
              {camera ? (
                <div className="stack-sm">
                  <video ref={video} className="v2-face-video" playsInline muted aria-label="Camera" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void capture()}>
                      Take the photo
                    </button>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={stopCamera}>
                      Close the camera
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <label className={`btn btn-soft btn-sm ${photoLocked ? "pointer-events-none opacity-50" : ""}`} aria-disabled={photoLocked}>
                    Upload a photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={photoLocked}
                      onChange={(e) => {
                        void fromFile(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <button type="button" className="btn btn-quiet btn-sm" disabled={photoLocked} onClick={() => void startCamera()}>
                    Use the camera
                  </button>
                </div>
              )}
              <p className="t-small t-muted">Kept privately in Aloudli, without the photo&rsquo;s place or camera details. Never used to recognise anyone.</p>
            </div>
          )}

          {error && (
            <p className="note note-warn t-small" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft({ kind: "initials" })} disabled={draft.kind === "initials"}>
              Use initials
            </button>
            <span className="flex gap-2">
              <button type="button" className="btn btn-quiet" onClick={close}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy || (draft.kind === "photo" && photoLocked)}>
                {busy ? "Saving…" : "Save"}
              </button>
            </span>
          </div>
        </div>
      </dialog>
    </>
  );
}

function Swatches({ label, colours, value, onPick }: { label: string; colours: readonly string[]; value: number; onPick: (i: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={label}>
      <span className="t-small w-24">{label}</span>
      {colours.map((c, i) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={`${label} ${i + 1}`}
          className="v2-face-swatch"
          style={{ background: c }}
          onClick={() => onPick(i)}
        />
      ))}
    </div>
  );
}
