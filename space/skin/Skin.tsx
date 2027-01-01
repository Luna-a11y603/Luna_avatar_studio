// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// The skin: the character fills the screen, moves, and answers a touch as well as a message.
// The panels are muse-talk's own.
import { useCallback, useEffect, useState } from "react";
import { character, language } from "../../../server/src/talk";
import { talk, useTalk } from "../core/talk";
import { text } from "../core/text";
import { Call, startCall } from "./Call";
import { Composer } from "./Composer";
import { ICONS } from "./icons";
import { LIVE_CSS } from "./live-style";
import { LogPanel, MemoryPanel, SettingsPanel } from "./panels";
import { Room, useScene } from "./scene";
import { Stage } from "./Stage";
import { CSS } from "./style";

const PANELS = ["log", "memory", "settings"] as const;

type PanelName = (typeof PANELS)[number];

export function Skin() {
  const state = useTalk();
  const { scene, choice, choose } = useScene();
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [calling, setCalling] = useState(false);
  const [gyroToggle, setGyroToggle] = useState<(() => Promise<boolean>) | null>(null);
  const [gyroOn, setGyroOn] = useState(false);
  const close = useCallback(() => setPanel(null), []);
  const hangUp = useCallback(() => setCalling(false), []);
  const onGyro = useCallback((fn: (() => Promise<boolean>) | null) => {
    setGyroToggle(() => fn);
    if (!fn) setGyroOn(false);
  }, []);

  useEffect(() => {
    document.title = character.title;
    void talk.load();
  }, []);

  return (
    <div className={`mt live scene-${scene} ${panel ? "has-panel" : ""} ${calling ? "is-calling" : ""}`} lang={language}>
      <style>{CSS + LIVE_CSS}</style>
      <Room scene={scene} />
      <Stage state={state} calling={calling} onGyro={onGyro} />

      {calling && <Call state={state} onEnd={hangUp} />}
      {!calling && <header className="topbar">
        <p className={`live-state is-${state.mood}`}>{text[state.mood]}</p>
        <nav>
          {gyroToggle && (
            <button
              className="round glass"
              aria-label="端末を振って揺らす"
              aria-pressed={gyroOn}
              onClick={() => {
                // Must call synchronously in tap handler so iOS Safari accepts requestPermission().
                void gyroToggle().then(setGyroOn);
              }}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="8.5" y="4.5" width="7" height="15" rx="1.6" />
                <path d="M5.2 8.5a5 5 0 0 0 0 7M18.8 8.5a5 5 0 0 1 0 7" />
              </svg>
            </button>
          )}
          {PANELS.map((name) => (
            <button
              key={name}
              className="round glass"
              aria-label={text[name]}
              aria-expanded={panel === name}
              onClick={() => setPanel(panel === name ? null : name)}
            >
              {ICONS[name]}
            </button>
          ))}
        </nav>
      </header>}
      {!calling && (
        <Composer
          state={state}
          onCall={() => {
            startCall();
            setPanel(null);
            setCalling(true);
          }}
        />
      )}

      {panel === "log" && <LogPanel state={state} onClose={close} />}
      {panel === "memory" && <MemoryPanel onClose={close} />}
      {panel === "settings" && (
        <SettingsPanel voiceOn={state.voiceOn} scene={choice} onScene={choose} onClose={close} />
      )}
    </div>
  );
}
