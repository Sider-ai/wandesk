import fs from "node:fs";
import path from "node:path";
const ids = fs.readdirSync("apps");
for (const id of ids) {
  const dir = path.join("apps", id);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dir, "app.json"), "utf8"),
  );
  if (
    manifest.id !== id ||
    !fs.existsSync(path.join(dir, "src")) ||
    !fs.existsSync(path.join(dir, "web/index.html"))
  )
    throw Error("Incomplete application: " + id);
  if (
    fs
      .readdirSync(dir, { recursive: true })
      .some((f) => f.split(path.sep).includes("node_modules"))
  )
    throw Error("Unexpected dependencies: " + id);
}
console.log("Verified", ids.length, "bundled applications");
