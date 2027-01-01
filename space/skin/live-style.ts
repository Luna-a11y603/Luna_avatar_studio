// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// What the moving character adds to style.ts.
export const LIVE_CSS = `
.live { grid-template-rows: auto minmax(0, 1fr) auto; }
.live .topbar { grid-row: 1; align-items: flex-start; pointer-events: none; }
.live .topbar nav { flex-direction: column; pointer-events: auto; }
.live .composer { grid-row: 3; }
.live-state { display: flex; align-items: center; gap: 7px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--glass); font-size: 12px; }
.live-state::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #45c486; }
.live-state.is-waiting::before { background: var(--accent); animation: blink 1.2s ease-in-out infinite; }
.live-state.is-speaking::before { background: #6ea8ff; }
.live-stage { position: absolute; inset: 0; }
.live-stage canvas { display: block; width: 100%; height: 100%; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.live-still { display: block; width: min(70vw, 340px); margin: 18vh auto 0; border-radius: 50%; }
.live-plain { width: fit-content; max-width: 86%; margin: 20px auto; padding: 12px 18px; border-radius: 18px; background: var(--bubble); color: var(--on-bubble); }
.live-bubble { position: absolute; z-index: 1; left: 50%; bottom: calc(118px + env(safe-area-inset-bottom)); width: max-content; min-width: 170px; max-width: min(88vw, 440px); padding: 26px 30px 24px; pointer-events: none; opacity: 0; visibility: hidden; transform: translate(-50%, 8px); transition: opacity 0.2s, transform 0.2s, visibility 0.2s; }
.live-bubble[hidden] { display: none; }
.live-bubble.shown { opacity: 1; visibility: visible; transform: translate(-50%, 0); }
.live-bubble p { position: relative; color: #3b3155; font-size: 17px; font-weight: 500; line-height: 1.65; line-break: strict; word-break: auto-phrase; overflow-wrap: anywhere; text-wrap: pretty; }
.bubble-art { position: absolute; inset: 0; filter: drop-shadow(0 6px 14px #17123359); }
.mt .bubble-art svg { display: block; width: 100%; height: 100%; overflow: visible; }
@media (min-aspect-ratio: 1/1) {
  .live-bubble { right: 6vw; bottom: 20vh; left: auto; max-width: min(32vw, 440px); transform: translate(0, 8px); }
  .live-bubble.shown { transform: none; }
}
.live-state.is-open::before { background: #45c486; animation: blink 1.6s ease-in-out infinite; }
.call-top { grid-row: 1; position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: calc(14px + env(safe-area-inset-top)) 16px 0; pointer-events: none; }
.call-state { padding: 8px 18px; font-size: 15px; font-weight: 700; -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
.call-detail { display: flex; flex-direction: column; align-items: center; gap: 8px; max-width: min(92%, 480px); }
.call-detail p { padding: 8px 16px; border-radius: 16px; background: var(--solid); font-size: 15px; text-align: center; overflow-wrap: anywhere; }
.call-detail p.hint { background: var(--glass); font-size: 13px; }
.call-detail .button { pointer-events: auto; }
.call-bottom { grid-row: 3; position: relative; z-index: 3; display: flex; justify-content: center; padding: 0 16px calc(22px + env(safe-area-inset-bottom)); pointer-events: none; }
.mt .call-end { display: grid; place-items: center; width: 68px; height: 68px; border-radius: 50%; background: #d63d42; color: #fff; pointer-events: auto; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.4); }
.mt .call-end svg { width: 30px; height: 30px; }
@media (min-width: 960px) { .live.has-panel .live-bubble { right: 430px; } }
.tap-hearts { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 2; }
.tap-heart { position: absolute; display: block; pointer-events: none; filter: drop-shadow(0 2px 8px rgba(245, 184, 208, 0.8)); animation: tap-heart-float 1.4s ease-out forwards; will-change: transform, opacity; }
.tap-heart svg { display: block; width: 100%; height: 100%; }
@keyframes tap-heart-float {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.6); }
  18% { opacity: 1; }
  100% { opacity: 0; transform: translate(calc(-50% + var(--drift, 0px)), -190%) scale(1.15) rotate(var(--rot, 8deg)); }
}
@keyframes tap-heart-calm {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.9); }
  25% { opacity: 0.95; }
  100% { opacity: 0; transform: translate(-50%, -80%) scale(1); }
}
@media (prefers-reduced-motion: reduce) { .tap-heart { animation-name: tap-heart-calm; } }
`;
