// Packages the Windows app: build → electron-builder produces an nsis
// installer + an unpacked directory.
//
//   npm run dist:win            Run this on a Windows machine; produces release/Wandesk_<version>_x64.exe and release/win-unpacked/
//
// Code signing (optional): set CSC_LINK / CSC_KEY_PASSWORD and electron-builder will automatically sign every exe.
import { execSync } from "child_process";
import fs from "fs";

if (process.platform !== "win32") throw new Error("dist:win can only be run on Windows");

const run = (cmd) => { console.log(`\n$ ${cmd}`); execSync(cmd, { stdio: "inherit" }); };

run("npm run build");


run("electron-builder --win --x64");

const out = fs.readdirSync("release").filter((n) => n.endsWith(".exe"));
if (!out.length) throw new Error("No installer was produced");
for (const f of out) console.log(`✅ release/${f}`);
