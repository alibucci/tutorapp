"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hiddenStopsCapture } from "@/lib/capture";
import type { CaptureInterruption } from "@/lib/types";

export type GateOptions = {
  /** RMS (0..1) the tutor's voice must exceed for audio to be written. */
  threshold: number;
  /** How long the gate stays open after the level drops below threshold. */
  holdMs: number;
};

export type RecorderState =
  | "idle"
  | "ready"
  | "recording"
  | "paused"
  | "stopped";

/** Why the recording paused on its own, if it did. */
export type AutoPauseReason = "screen-off" | null;

type Options = {
  /** Classroom mode gates the signal so only near-mic speech is transcribed. */
  gate?: GateOptions | null;
  /** Fired when the recording pauses itself, so callers can stop their own work. */
  onAutoPause?: (reason: NonNullable<AutoPauseReason>) => void;
};

type MeterMessage = {
  level: number;
  open: boolean;
  elapsedMs: number;
  openMs: number;
};

const WORKLET_URL = "/tutor-gate-worklet.js";

/**
 * Captures the tutor's microphone only.
 *
 * Nothing is kept. The recording is never uploaded or stored: the encoder runs
 * so the gate and the timers behave exactly as they will once audio goes to a
 * server-side recogniser, but every chunk is dropped as it is produced.
 *
 * Signal path: mic -> AudioWorklet (measure + gate) -> MediaRecorder. All
 * metering, gating and timekeeping happen on the audio thread, so a hidden page
 * or a locked screen cannot freeze them - see public/tutor-gate-worklet.js.
 *
 * What the audio thread cannot survive is the capture itself being torn down,
 * which is what iOS does on lock. Those events are recorded as interruptions
 * rather than passing silently.
 */
export function useTutorRecorder(options: Options = {}) {
  const { gate = null, onAutoPause } = options;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>("");
  const [state, setState] = useState<RecorderState>("idle");
  const [level, setLevel] = useState(0);
  const [gateOpen, setGateOpen] = useState(true);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [openMs, setOpenMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [interruptions, setInterruptions] = useState<CaptureInterruption[]>([]);
  const [autoPaused, setAutoPaused] = useState<AutoPauseReason>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  /** The metered (and, in classroom mode, gated) signal clips are cut from. */
  const outputRef = useRef<MediaStream | null>(null);
  const clipRef = useRef<{ recorder: MediaRecorder; chunks: Blob[] } | null>(null);
  const moduleLoadedRef = useRef(false);
  const recordingRef = useRef(false);
  const onAutoPauseRef = useRef(onAutoPause);

  useEffect(() => {
    onAutoPauseRef.current = onAutoPause;
  }, [onAutoPause]);

  /** Only worth flagging while the tape is rolling. */
  const noteInterruption = useCallback((kind: CaptureInterruption["kind"]) => {
    if (!recordingRef.current) return;
    setInterruptions((prev) =>
      prev.length && prev[prev.length - 1].kind === kind
        ? prev
        : [...prev, { at: new Date().toISOString(), kind }],
    );
  }, []);

  const gateRef = useRef(gate);

  /** Hand the worklet the current gate settings. */
  const pushConfig = useCallback((g: GateOptions | null) => {
    nodeRef.current?.port.postMessage({
      type: "config",
      enabled: g !== null,
      threshold: g?.threshold,
      holdMs: g?.holdMs,
    });
  }, []);

  const refreshDevices = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    setDevices(all.filter((d) => d.kind === "audioinput"));
  }, []);

  /** Asks for the mic, builds the graph, and starts metering. */
  const arm = useCallback(
    async (id?: string) => {
      setError(null);
      try {
        streamRef.current?.getTracks().forEach((t) => t.stop());

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: id ? { exact: id } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        streamRef.current = stream;

        const track = stream.getAudioTracks()[0];
        // iOS fires these when the audio session is taken away on lock.
        track?.addEventListener("mute", () => noteInterruption("track-muted"));
        track?.addEventListener("ended", () => noteInterruption("track-ended"));

        await refreshDevices();
        const actual = track?.getSettings().deviceId;
        if (actual) setDeviceId(actual);

        const ctx = ctxRef.current ?? new AudioContext();
        ctxRef.current = ctx;
        ctx.onstatechange = () => {
          if (ctx.state !== "running") noteInterruption("audio-suspended");
        };
        if (ctx.state !== "running") await ctx.resume();

        if (!moduleLoadedRef.current) {
          await ctx.audioWorklet.addModule(WORKLET_URL);
          moduleLoadedRef.current = true;
        }

        const source = ctx.createMediaStreamSource(stream);
        const node = new AudioWorkletNode(ctx, "tutor-gate", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        node.port.onmessage = (event: MessageEvent<MeterMessage>) => {
          const { level: l, open, elapsedMs: e, openMs: o } = event.data;
          setLevel(l);
          setGateOpen(open);
          if (recordingRef.current) {
            setElapsedMs(e);
            setOpenMs(o);
          }
        };
        const dest = ctx.createMediaStreamDestination();

        source.connect(node);
        node.connect(dest);
        nodeRef.current = node;
        outputRef.current = dest.stream;
        pushConfig(gateRef.current);

        const recorder = new MediaRecorder(dest.stream, {
          mimeType: pickMimeType(),
          // Mono speech is transparent well below the browser default.
          audioBitsPerSecond: 24000,
        });
        // Dropped on purpose: recordings are not kept anywhere.
        recorder.ondataavailable = () => {};
        recorderRef.current = recorder;

        setState("ready");
      } catch (e) {
        setError(explainMicError(e));
        setState("idle");
      }
    },
    [refreshDevices, noteInterruption, pushConfig],
  );

  useEffect(() => {
    gateRef.current = gate;
    pushConfig(gate);
  }, [gate, pushConfig]);

  const start = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "recording") return;

    const ctx = ctxRef.current;
    if (ctx && ctx.state !== "running") await ctx.resume();

    setElapsedMs(0);
    setOpenMs(0);
    setInterruptions([]);
    setAutoPaused(null);
    recordingRef.current = true;
    nodeRef.current?.port.postMessage({ type: "start" });
    recorder.start(1000);
    setState("recording");
  }, []);

  const pause = useCallback(
    (reason: AutoPauseReason = null) => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.state !== "recording") return;
      recordingRef.current = false;
      nodeRef.current?.port.postMessage({ type: "pause" });
      recorder.pause();
      setAutoPaused(reason);
      setState("paused");
    },
    [],
  );

  const resume = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "paused") return;

    const ctx = ctxRef.current;
    if (ctx && ctx.state !== "running") await ctx.resume();

    recordingRef.current = true;
    nodeRef.current?.port.postMessage({ type: "resume" });
    recorder.resume();
    setAutoPaused(null);
    setState("recording");
  }, []);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recordingRef.current = false;
    nodeRef.current?.port.postMessage({ type: "stop" });
    recorder.stop();
    setState("stopped");
  }, []);

  // On a phone or tablet a hidden page means the screen went off or the tutor
  // switched apps, and the capture is about to be torn down - so stop cleanly
  // here rather than record something we cannot vouch for. Everything
  // captured so far is kept; resuming is one tap.
  //
  // On a computer a hidden page is the slides' window in front of this one,
  // and the microphone carries on: pausing there cut lessons off the moment
  // the tutor started presenting. A real loss of the mic still shows up
  // through the track and audio-context events above.
  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState !== "hidden") return;
      if (!hiddenStopsCapture()) return;
      if (recorderRef.current?.state !== "recording") return;
      noteInterruption("page-hidden");
      pause("screen-off");
      onAutoPauseRef.current?.("screen-off");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [noteInterruption, pause]);

  /**
   * Begin one self-contained recording - a debrief answer, a microphone test -
   * that is kept, unlike the lesson recorder's chunks, so it can be sent to be
   * transcribed. Each clip is its own file with its own header; slicing one
   * long recording would leave every piece after the first unreadable.
   *
   * Call it inside the tap: a context that has not been resumed by a gesture
   * records silence.
   */
  const startClip = useCallback((): boolean => {
    const stream = outputRef.current;
    if (!stream) return false;
    if (ctxRef.current && ctxRef.current.state !== "running") void ctxRef.current.resume();
    const recorder = new MediaRecorder(stream, {
      mimeType: pickMimeType(),
      // Sent as recorded, so this is what crosses the network: about 4 KB a
      // second. A one-minute test through Deepgram read the same words at 32
      // kbit/s as from WAV seven times the size, and the size is what a slow
      // mobile connection in China could not carry.
      audioBitsPerSecond: 32000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.start();
    clipRef.current = { recorder, chunks };
    return true;
  }, []);

  /** Finish the current clip. Null if none was running. */
  const endClip = useCallback((): Promise<Blob | null> => {
    const clip = clipRef.current;
    clipRef.current = null;
    if (!clip || clip.recorder.state === "inactive") return Promise.resolve(null);
    return new Promise((resolve) => {
      clip.recorder.onstop = () =>
        resolve(new Blob(clip.chunks, { type: clip.recorder.mimeType || "audio/webm" }));
      clip.recorder.stop();
    });
  }, []);

  const release = useCallback(() => {
    recordingRef.current = false;
    if (clipRef.current?.recorder.state !== "inactive") clipRef.current?.recorder.stop();
    clipRef.current = null;
    outputRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    nodeRef.current?.disconnect();
    nodeRef.current = null;
    void ctxRef.current?.close();
    ctxRef.current = null;
    moduleLoadedRef.current = false;
  }, []);

  useEffect(() => release, [release]);

  return {
    devices,
    deviceId,
    state,
    level,
    gateOpen,
    elapsedMs,
    openMs,
    error,
    interruptions,
    autoPaused,
    arm,
    start,
    pause,
    resume,
    stop,
    release,
    startClip,
    endClip,
    refreshDevices,
  };
}

export function pickMimeType(): string {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const type of candidates) {
    if (
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported(type)
    ) {
      return type;
    }
  }
  return "";
}

/**
 * What went wrong with the microphone, in words a tutor can act on. The
 * browser's own messages ("Not supported", "Permission denied") say what
 * failed but not what to do about it.
 */
export function explainMicError(e: unknown): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : "";
  if (typeof navigator !== "undefined" && !navigator.mediaDevices) {
    return "This page cannot use a microphone here. Open it at https://aloudli.com in Safari or Chrome - not inside WeChat or another app's browser.";
  }
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Microphone access was refused. Allow the microphone for this site in the browser's settings, then reload the page.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No microphone was found. Plug one in or pick another, then reload.";
    case "NotReadableError":
    case "AbortError":
      return "The microphone is busy - another app (a call, a video meeting) is using it. Close that, then reload.";
    case "NotSupportedError":
      return "This browser cannot record here. Use Safari on iPhone, or Chrome on Android or a computer.";
    default:
      return "Could not open the microphone. Reload the page; if it keeps happening, open /check to see what is wrong.";
  }
}
