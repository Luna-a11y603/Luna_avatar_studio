// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
export async function buildClient() {
  const built = await Bun.build({
    entrypoints: ["client/index.html"], outdir: "client/dist", target: "browser", minify: true, publicPath: "./",
    naming: { entry: "[name].[ext]", chunk: "assets/[name]-[hash].[ext]", asset: "assets/[name]-[hash].[ext]" },
  });
  if (!built.success) throw new AggregateError(built.logs, "client");
}
