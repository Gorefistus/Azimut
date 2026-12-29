import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { lines, parse } from "./parse.mjs";

const [language, ...files] = process.argv.slice(2);
if (!["en-US", "ru-RU"].includes(language) || !files.length) {
  console.error(
    "Usage: node experiments/ocr/scan.mjs en-US|ru-RU screenshot [more files...]",
  );
  process.exit(2);
}
const exe = fileURLToPath(
  new URL("../../.work/ocr-bin/ReadScreen.exe", import.meta.url),
);
const read = (file, mode) =>
  JSON.parse(
    execFileSync(exe, [language, file, mode], {
      encoding: "utf8",
      timeout: 20000,
      windowsHide: true,
    }),
  );
const reports = files.map((file) => {
  try {
    const full = read(file, "full");
    let result = parse(full);
    const raw = { full: lines(full) };
    if (["unknown", "panel-needed"].includes(result.type)) {
      const mode = result.type === "unknown" ? "hud" : "panel";
      const region = read(file, mode);
      raw[mode] = lines(region);
      result = parse(full, region);
    }
    return { file, result, raw };
  } catch (error) {
    process.exitCode = 1;
    return { file, error: error.message };
  }
});
console.log(JSON.stringify(reports, null, 2));
