const build = await Bun.build({entrypoints:["./bench.ts"], target:"browser", minify:true});
if (!build.success) throw build.logs;
await Bun.write("bench.html", "<body><script>" + await build.outputs[0].text() + "</script>");
