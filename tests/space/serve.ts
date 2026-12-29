// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Runs a made space without Muse: its real actions on SQLite, with an agent that answers at once.
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const { Actions } = await import(join(root, "server/src/actions.ts"));
const { contracts, handlers } = await import(join(root, "server/src/privileged.ts"));
const sqlite = new Database(":memory:");
for (const sql of readFileSync(join(root, "drizzle/0002_muse_talk.sql"), "utf8").split("--> statement-breakpoint")) sqlite.run(sql);
const db = drizzle(sqlite);
const prompts: string[] = [];
const voices = join(root, "shared/voice");
mkdirSync(voices, { recursive: true });

function tone(seconds: number): Buffer {
  const rate = 24000, count = Math.round(rate * seconds), out = Buffer.alloc(44 + count * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + count * 2, 4); out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(count * 2, 40);
  // Syllables: a voice-like buzz that opens and closes four times a second.
  for (let i = 0; i < count; i++) {
    const t = i / rate, loud = Math.max(0, Math.sin(2 * Math.PI * 4 * t));
    out.writeInt16LE(Math.round(9000 * loud * (Math.sin(2 * Math.PI * 220 * t) + .5 * Math.sin(2 * Math.PI * 880 * t))), 44 + i * 2);
  }
  return out;
}
function voice(name: string, seconds: number) {
  writeFileSync(join(voices, name + ".part"), tone(seconds));
  renameSync(join(voices, name + ".part"), join(voices, name));
}

const ctx = {
  db: () => db,
  agent: {
    async spawnTask(prompt: string) {
      prompts.push(prompt);
      const id = Number(/"turnId": (\d+)/.exec(prompt)?.[1]);
      if (id) setTimeout(async () => {
        await call("saveReply", { turnId: id, segments: [{ emotion: "surprised", text: "三つ！？ よく起きてたな。" }, { emotion: "happy", text: "そこだけは褒めてあげる。" }] });
        await call("remember", { text: "12月29日に会議が三つあった" });
        setTimeout(() => voice(`turn-${id}-1.wav`, 2), 300);
        setTimeout(() => voice(`turn-${id}-2.wav`, 2), 600);
      }, 1200);
      return { ok: true };
    },
  },
  async executePrivileged(contract: unknown, args: unknown) {
    const name = Object.keys(contracts).find((k) => contracts[k] === contract)!;
    return contracts[name].response.parse(await handlers[name](contracts[name].request.parse(args)));
  },
};
async function call(name: string, args: unknown) {
  const action = Actions[name];
  return action.response.parse(await action.handler(ctx, action.request.parse(args)));
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? 0), hostname: "127.0.0.1",
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/prompts") return Response.json(prompts);
    if (path === "/voice") { for (const id of (await req.json()) as string[]) voice(id, 1.5); return Response.json({}); }
    if (path.startsWith("/api/")) {
      try { return Response.json(await call(path.slice(5), await req.json())); }
      catch (error) { return Response.json({ error: String(error) }, { status: 500 }); }
    }
    const file = Bun.file(join(root, "client/dist", path === "/" ? "index.html" : path));
    return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
  },
});
console.log(`http://127.0.0.1:${server.port}`);
