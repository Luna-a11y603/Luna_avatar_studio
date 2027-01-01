// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// The character herself, drawn from her picture. live.js moves her; this hands it the conversation.
import { useEffect, useRef, useState } from "react";
import { character } from "../../../server/src/talk";
// @ts-ignore: plain JS, shared with Luna Avatar Studio
import { createLive } from "../avatar/live.js";
import { nowPlaying } from "../core/audio";
import { faceOf } from "../core/faces";
import { preloadLines } from "../core/lines";
import { talk, type TalkState } from "../core/talk";

type Line = { text: string; emotion: string; voice: string | null };
type Live = {
  greet(): void;
  follow(state: TalkState): void;
  toggleGyro?(): Promise<boolean>;
  gyroNeedsTap?: boolean;
};

export function Stage({ state, calling, onGyro }: {
  state: TalkState;
  calling: boolean;
  onGyro?: (toggle: (() => Promise<boolean>) | null) => void;
}) {
  const inCall = useRef(calling);
  inCall.current = calling;
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const bubble = useRef<HTMLDivElement | null>(null);
  const greeted = useRef(false);
  const [live, setLive] = useState<Live | null>(null);
  const [failed, setFailed] = useState(false);
  // A phone may take the picture away in the background; a new canvas brings it back.
  const [round, setRound] = useState(0);

  useEffect(() => {
    const element = canvas.current;
    const words = bubble.current;
    if (!element || !words) return;
    const stop = new AbortController();
    const host = {
      userName: character.userName,
      playing: nowPlaying,
      mood: () => talk.get().mood,
      calling: () => inCall.current,
      stop: () => talk.stop(),
      voiceOn: () => talk.get().voiceOn,
      say: (line: Line) => void talk.sayLine(line),
      show: (line: Line) => talk.showLine(line),
      preload: (names: (string | null)[]) => void preloadLines(names),
      unlock: () => void talk.unlock(),
    };
    element.addEventListener("webglcontextlost", () => setRound((n) => n + 1), { signal: stop.signal });
    (createLive(element, words, host, stop.signal) as Promise<Live | null>).then((made) => {
      // The page may have been drawn anew meanwhile; the later one counts.
      if (!stop.signal.aborted) {
        setLive(made);
        onGyro?.(made?.gyroNeedsTap && made.toggleGyro ? () => made.toggleGyro!() : null);
      }
    }, (error: unknown) => {
      if (stop.signal.aborted) return;
      console.error(error);
      setFailed(true);
    });
    return () => {
      stop.abort();
      words.replaceChildren();
      setLive(null);
      onGyro?.(null);
    };
  }, [round]);

  useEffect(() => live?.follow(state), [live, state]);
  useEffect(() => {
    if (!live || !state.loaded || greeted.current) return;
    greeted.current = true;
    if (state.mood === "idle") live.greet();
  }, [live, state.loaded, state.mood]);

  return (
    <main className="live-stage" data-ready={live !== null}>
      {failed ? (
        <img className="live-still" src={faceOf(state.emotion)} alt={character.name} />
      ) : (
        <canvas key={round} ref={canvas} role="img" aria-label={`${character.name}。触ると反応します`} />
      )}
      <div className="live-bubble" ref={bubble} role="status" hidden={failed} />
      {failed && state.line && <p className="live-plain">{state.line}</p>}
    </main>
  );
}
