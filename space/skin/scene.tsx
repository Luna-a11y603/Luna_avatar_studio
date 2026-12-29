// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// The room behind the character: day, evening or night, by the clock or as chosen.
import { useEffect, useState } from "react";
import day from "./assets/day.webp";
import evening from "./assets/evening.webp";
import night from "./assets/night.webp";

const ROOMS = { day, evening, night };

export type Scene = keyof typeof ROOMS;
export type SceneChoice = Scene | "auto";

export const SCENE_CHOICES: SceneChoice[] = ["auto", "day", "evening", "night"];

const STORAGE_KEY = "live2d-space:scene";

function sceneAt(date: Date): Scene {
  const hour = date.getHours();
  if (hour >= 5 && hour < 16) return "day";
  if (hour >= 16 && hour < 19) return "evening";
  return "night";
}

// Kept in this browser, where storage may be refused; it then holds until the page closes.
function savedChoice(): SceneChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return SCENE_CHOICES.find((choice) => choice === saved) ?? "auto";
  } catch {
    return "auto";
  }
}

export function useScene() {
  const [choice, setChoice] = useState(savedChoice);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  function choose(value: SceneChoice) {
    setChoice(value);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // not kept
    }
  }
  return { scene: choice === "auto" ? sceneAt(now) : choice, choice, choose };
}

export function Room({ scene }: { scene: Scene }) {
  return (
    <div className="room" aria-hidden="true">
      {(Object.keys(ROOMS) as Scene[]).map((name) => (
        <picture key={name} className={name === scene ? "shown" : ""}>
          <img src={ROOMS[name]} alt="" />
        </picture>
      ))}
      <div className="shade" />
    </div>
  );
}
