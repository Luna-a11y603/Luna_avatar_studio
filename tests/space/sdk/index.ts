// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Stands in for Muse's own SDK, which is not published. Only what the template uses.
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { z } from "zod";
export { z };
export type ActionsModule = Record<string, unknown>;
type Ctx = {
  db<T extends Record<string, unknown>>(): BaseSQLiteDatabase<"async", unknown, T>;
  agent: { spawnTask(prompt: string, options: object): Promise<{ ok: boolean }> };
  executePrivileged<C extends Contract>(contract: C, args: z.infer<C["request"]>): Promise<z.infer<C["response"]>>;
};
export type Contract = { request: z.ZodTypeAny; response: z.ZodTypeAny; timeoutMs: number };
export function defineAction<Q extends z.ZodTypeAny, R extends z.ZodTypeAny>(action: {
  description: string; request: Q; response: R; privileged?: Contract[];
  handler(ctx: Ctx, args: z.infer<Q>): Promise<z.infer<R>>;
}) { return action; }
export function definePrivilegedContracts<T extends Record<string, Contract>>(contracts: T): T { return contracts; }
export function definePrivilegedHandlers<T extends Record<string, Contract>>(
  _contracts: T, handlers: { [K in keyof T]: (args: z.infer<T[K]["request"]>) => Promise<z.infer<T[K]["response"]>> },
) { return handlers; }
