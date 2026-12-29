// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// The text field, with one round button that sends or stops her, and one that starts a call.
// Messages float above the field, so that none of them moves the character.
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { useState, type FormEvent, type ReactNode } from "react";
import type { Actions } from "../../../server/src/actions";
import { talk, type TalkState } from "../core/talk";
import { text } from "../core/text";
import { PHONE } from "./Call";
import { ICONS } from "./icons";

const FIELDS = actionFields<typeof Actions>();

/** The one message worth showing now, the most pressing first. */
function message(state: TalkState): ReactNode {
  if (state.needsTap) {
    return (
      <button className="button primary" onClick={() => void talk.unlock()}>
        {ICONS.play}
        {text.tapToHear}
      </button>
    );
  }
  if (state.mood === "waiting") {
    const asked = state.turns.at(-1);
    return asked && !asked.segments ? <p className="said">{asked.userText}</p> : null;
  }
  if (state.notice) return <p className="note">{state.notice}</p>;
  if (state.voiceSource === "chibi") return <p className="note">{text.spareVoice}</p>;
  return null;
}

export function Composer({ state, onCall }: { state: TalkState; onCall: () => void }) {
  const [draft, setDraft] = useState("");
  const hasDraft = draft.trim() !== "";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!hasDraft || state.mood === "waiting") return;
    void talk.send(draft);
    setDraft("");
  }

  return (
    <footer className="composer">
      <div className="messages" role="status">
        {message(state)}
      </div>
      <form onSubmit={submit}>
        <input
          {...FIELDS.talk.text}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // The Enter that settles a Japanese conversion does not send.
            if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault();
          }}
          placeholder={text.talkTo}
          aria-label={text.talkTo}
          enterKeyHint="send"
          autoComplete="off"
        />
        <button type="button" className="round mic" aria-label="通話する" onClick={onCall}>
          {PHONE}
        </button>
        {state.mood === "speaking" && !hasDraft ? (
          <button key="stop" type="button" className="round act" aria-label={text.stopSpeaking} onClick={() => talk.stop()}>
            {ICONS.stop}
          </button>
        ) : (
          <button key="send" type="submit" className="round act" aria-label={text.send} disabled={!hasDraft || state.mood === "waiting"}>
            {ICONS.send}
          </button>
        )}
      </form>
    </footer>
  );
}
