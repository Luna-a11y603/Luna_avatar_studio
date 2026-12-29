// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
export function createActionClient<T extends Record<string, any>>() {
  return new Proxy({}, {
    get: (_, name: string) => async (args: unknown) => {
      const res = await fetch("./api/" + name, { method: "POST", body: JSON.stringify(args) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      return data;
    },
  }) as { [K in keyof T]: (args: Parameters<T[K]["handler"]>[1]) => ReturnType<T[K]["handler"]> };
}
import type { Actions } from "../../server/src/actions";
export const api = createActionClient<typeof Actions>();
