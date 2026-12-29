// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Recordings of what she says when touched: shared/voice/line-<id>.wav, made once by speak-lines.py.
import { api } from "../api";
import { decodeWav } from "./audio";
import { sleep } from "./voice";

const RETRY = 60_000; // a recording that is not there yet is asked for again after this long
const KEEP = 40;
const files = new Map<string, Promise<string | null>>();
const missing = new Map<string, number>();

function file(name: string): Promise<string | null> {
  if (Date.now() - (missing.get(name) ?? -Infinity) < RETRY) return Promise.resolve(null);
  let got = files.get(name);
  if (!got) {
    got = api.readVoice({ name }).then(
      (r) => (r.found ? r.audio : null),
      () => null,
    );
    files.set(name, got);
    const oldest = files.keys().next().value;
    if (files.size > KEEP && oldest) files.delete(oldest);
    void got.then((audio) => {
      if (audio !== null) return;
      files.delete(name);
      missing.set(name, Date.now());
    });
  }
  return got;
}

/** The recording, or null when there is none or it takes longer than `wait` ms. */
export async function lineVoice(name: string, wait = 3_000): Promise<AudioBuffer | null> {
  const audio = await Promise.race([file(name), sleep(wait).then(() => null)]);
  return audio === null ? null : decodeWav(audio).catch(() => null);
}

let round = 0;
/** Fetch these one after another; a later call takes over. Stops when they have not been made yet. */
export async function preloadLines(names: (string | null)[]) {
  const mine = ++round;
  for (const name of names) {
    if (mine !== round) return;
    if (name && (await file(name)) === null) return;
  }
}
