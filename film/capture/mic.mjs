// A microphone the take controls: the page's getUserMedia gets a stream fed
// from local WAV lines (notes/howto/mic), played when the script says so.
// The app itself is untouched - it records, gates and transcribes this audio
// exactly as it would a real mic (Deepgram on the live server).
import { readFileSync } from "node:fs";
const MIC = new URL("../notes/howto/mic/", import.meta.url).pathname;

export async function installMic(context, label = "MacBook Pro Microphone") {
  await context.route("**/__mic/*.wav", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    route.fulfill({ body: readFileSync(MIC + name), contentType: "audio/wav" });
  });
  await context.addInitScript((label) => {
    // A laptop's Chrome holds the screen awake; the headless shell has no
    // Wake Lock API, so it gets the standard one here.
    {
      Object.defineProperty(Navigator.prototype, "wakeLock", { configurable: true, get: () => ({ request: async () => {
        const s = new EventTarget(); s.released = false; s.type = "screen";
        s.release = async () => { s.released = true; s.dispatchEvent(new Event("release")); };
        return s;
      } }) });
    }
    const md = navigator.mediaDevices;
    if (!md) return;
    let ctx, dest;
    const ensure = async () => {
      if (!ctx) { ctx = new AudioContext({ sampleRate: 48000 }); dest = ctx.createMediaStreamDestination(); }
      if (ctx.state !== "running") await ctx.resume();
    };
    const dev = { deviceId: "default", kind: "audioinput", label, groupId: "builtin", toJSON() { return this; } };
    md.enumerateDevices = async () => [dev];
    md.getUserMedia = async () => { await ensure(); return new MediaStream(dest.stream.getAudioTracks().map((t) => t.clone())); };
    window.__say = async (name) => {
      await ensure();
      const buf = await (await fetch("/__mic/" + name + ".wav")).arrayBuffer();
      const audio = await ctx.decodeAudioData(buf);
      const src = ctx.createBufferSource(); src.buffer = audio; src.connect(dest); src.start();
      return audio.duration;
    };
  }, label);
}

/** Speak a line into the mic and wait until it has been said. */
export async function say(api, name, after = 1200) {
  api.mark(`say:${name}`);
  const d = await api.page.evaluate((n) => window.__say(n), name);
  await api.sleep(d * 1000 + after);
}
