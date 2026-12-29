// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// A call: she listens, answers aloud, and listens again, until the user hangs up.
//
// The idea and the layout come from the call in the user's own Muse space. The ears are
// muse-talk's: they hear where a sentence ends, send it, and stay shut while she thinks or speaks.
import { useEffect, type ReactNode } from "react";
import { ears, useEars, type EarsState } from "../core/ears";
import { micSupport } from "../core/input";
import { talk, type TalkState } from "../core/talk";
import { text } from "../core/text";
import { ICONS } from "./icons";

const HANDSET = "M6.5 4h3l1.4 4-2 1.6a12 12 0 0 0 5.5 5.5l1.6-2 4 1.4v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4Z";
export const PHONE = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={HANDSET} />
  </svg>
);
const HANG_UP = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={HANDSET} transform="rotate(135 12 12)" />
  </svg>
);
const MIC = micSupport();

/** Call from a tap: a phone allows the microphone and sound only then. */
export function startCall() {
  void talk.unlock();
  if (MIC.usable) void ears.start();
}

function status(state: TalkState, hearing: EarsState): string {
  if (!MIC.usable) return "この画面では通話できません";
  if (hearing.status === "error") return "通話を始められませんでした";
  if (hearing.status === "loading") {
    const percent = Math.round(hearing.progress * 100);
    return text.preparingEars + (percent > 0 && percent < 100 ? ` ${percent}%` : "");
  }
  return state.mood === "idle" ? text.listening : text[state.mood];
}

function detail(state: TalkState, hearing: EarsState): ReactNode {
  if (!MIC.usable) return <p role="alert">{MIC.reason}です。スマホの Muse アプリで開くと通話できます。</p>;
  if (hearing.status === "error") {
    return (
      <>
        <p role="alert">{hearing.error}</p>
        <button className="button primary" onClick={startCall}>
          もう一度かける
        </button>
      </>
    );
  }
  if (state.needsTap) {
    return (
      <button className="button primary" onClick={() => void talk.unlock()}>
        {ICONS.play}
        {text.tapToHear}
      </button>
    );
  }
  if (hearing.partial) return <p>{hearing.partial}</p>;
  if (state.mood === "waiting") {
    const asked = state.turns.at(-1);
    return asked && !asked.segments ? <p>{asked.userText}</p> : null;
  }
  if (state.mood === "speaking") return <p className="hint">画面をタップすると、話すのを止めて聞きます</p>;
  return state.notice ? <p role="alert">{state.notice}</p> : null;
}

export function Call({ state, onEnd }: { state: TalkState; onEnd: () => void }) {
  const hearing = useEars();

  function end() {
    ears.stop();
    talk.stop();
    onEnd();
  }

  // A phone that goes to sleep would end the call, so keep it awake. Not every host allows it.
  useEffect(() => {
    let over = false;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request("screen").then(
      (got) => {
        if (over) void got.release();
        else lock = got;
      },
      () => undefined,
    );
    return () => {
      over = true;
      void lock?.release();
    };
  }, []);

  // Never listen from the background. The question for permission may hide the page too, so not before it.
  useEffect(() => {
    const hidden = () => {
      if (!document.hidden || ears.get().status !== "listening") return;
      ears.stop();
      talk.stop();
      onEnd();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [onEnd]);

  const open = hearing.status === "listening" && state.mood === "idle";
  return (
    <>
      <div className="call-top">
        <p className={`live-state call-state ${open ? "is-open" : `is-${state.mood}`}`} role="status">
          {status(state, hearing)}
        </p>
        <div className="call-detail">{detail(state, hearing)}</div>
      </div>
      <footer className="call-bottom">
        <button className="call-end" aria-label="通話を終わる" onClick={end} autoFocus>
          {HANG_UP}
        </button>
      </footer>
    </>
  );
}
