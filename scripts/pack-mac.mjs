// Packages the macOS app: build → electron-builder produces the .app
// (release mode signs bottom-up with Apple codesign, notarizes, staples, and produces a dmg).
//
//   npm run dist:mac            Personal ad-hoc .app (fast, no signing/notarization)
//   npm run dist:mac:release    Release: APPLE_SIGN_IDENTITY + APPLE_NOTARY_PROFILE → signed + notarized .app & .dmg
import { execFileSync, execSync } from "child_process";
import fs from "fs";
import path from "path";

const release = process.argv.includes("--release");
const run = (cmd, env = {}) => {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { stdio: "inherit", env: { ...process.env, ...env } });
};
const capture = (cmd) => execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString();

const identity = process.env.APPLE_SIGN_IDENTITY || "";
const profile = process.env.APPLE_NOTARY_PROFILE || "";

if (release) {
  if (!identity) throw new Error('Missing APPLE_SIGN_IDENTITY (e.g. "Developer ID Application: Your Team (TEAMID)")');
  if (!profile) throw new Error("Missing APPLE_NOTARY_PROFILE (keychain profile stored via xcrun notarytool store-credentials)");
  if (!capture("security find-identity -v -p codesigning").includes(identity))
    throw new Error(`No signing certificate in the keychain: ${identity}`);
  try {
    capture(`xcrun notarytool history --keychain-profile "${profile}"`);
  } catch {
    throw new Error(`notarytool can't authenticate with profile: ${profile}`);
  }
  console.log(`Signing: ${identity}\nNotarizing: ${profile}`);
}

run("npm run build");

const localElectron = fs.existsSync("node_modules/electron/dist")
  ? " -c.electronDist=node_modules/electron/dist"
  : "";

// Package .app without @electron/osx-sign walking 30k non-Mach-O web/font files.
// In release mode we sign only real Mach-O binaries, frameworks, helpers, and the bundle bottom-up.
run(`electron-builder --mac dir --arm64${localElectron}`, {
  CSC_IDENTITY_AUTO_DISCOVERY: "false",
});

const app = "release/mac-arm64/Wandesk.app";
if (!fs.existsSync(app)) throw new Error("No .app was produced");

function codesign(target, entitlements) {
  const args = [
    "--sign",
    identity,
    "--force",
    "--timestamp",
    "--options",
    "runtime",
    ...(entitlements ? ["--entitlements", entitlements] : []),
    target,
  ];
  execFileSync("codesign", args, { stdio: "inherit" });
}

if (release) {
  const inheritEnt = "build/entitlements.mac.inherit.plist";
  const mainEnt = "build/entitlements.mac.plist";

  console.log("\nSigning Mach-O binaries inside Resources/app...");
  const appMachO = capture(
    `find "${app}/Contents/Resources/app" -type f \\( -name "*.node" -o -name "*.dylib" -o -name "*.so" -o -perm +111 \\) -print0 | xargs -0 file 2>/dev/null | grep "Mach-O" | cut -d: -f1 | sort -u`,
  )
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s && fs.existsSync(s));
  for (const bin of appMachO) {
    console.log(`  sign ${bin}`);
    const isLib = /\.(node|dylib|so)$/.test(bin);
    codesign(bin, isLib ? undefined : inheritEnt);
  }

  console.log("\nSigning Electron frameworks & helpers bottom-up...");
  const fwDir = path.join(app, "Contents/Frameworks");
  // 1. Standalone dylibs & helper executables inside frameworks
  const fwBinaries = capture(
    `find "${fwDir}" -type f \\( -name "*.dylib" -o -name "chrome_crashpad_handler" -o -name "ShipIt" \\) | sort -u`,
  )
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const bin of fwBinaries) {
    console.log(`  sign ${bin}`);
    const isLib = /\.(dylib|so)$/.test(bin);
    codesign(bin, isLib ? undefined : inheritEnt);
  }

  // 2. Frameworks
  for (const entry of fs.readdirSync(fwDir)) {
    if (entry.endsWith(".framework")) {
      const target = path.join(fwDir, entry);
      console.log(`  sign ${target}`);
      codesign(target, inheritEnt);
    }
  }

  // 3. Helper .app bundles
  for (const entry of fs.readdirSync(fwDir)) {
    if (entry.endsWith(".app")) {
      const target = path.join(fwDir, entry);
      console.log(`  sign ${target}`);
      codesign(target, inheritEnt);
    }
  }

  // 4. Main app bundle
  console.log(`  sign ${app}`);
  codesign(app, mainEnt);

  run(`codesign --verify --deep --strict --verbose=2 "${app}"`);

  // Build clean compressed DMG with /Applications symlink
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const dmg = `release/Wandesk_${pkg.version}_arm64.dmg`;
  const stage = "release/.dmg-stage";
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(dmg, { force: true });
  fs.mkdirSync(stage, { recursive: true });
  run(`ditto "${app}" "${stage}/Wandesk.app"`);
  fs.symlinkSync("/Applications", path.join(stage, "Applications"));
  run(`hdiutil create -volname "Wandesk" -srcfolder "${stage}" -ov -format UDZO "${dmg}"`);
  fs.rmSync(stage, { recursive: true, force: true });

  // Sign + Notarize + Staple the DMG (also notarizes the .app inside)
  codesign(dmg);
  run(`xcrun notarytool submit "${dmg}" --keychain-profile "${profile}" --wait`);
  run(`xcrun stapler staple "${dmg}"`);
  run(`xcrun stapler staple "${app}"`);
  run(`xcrun stapler validate "${dmg}"`);
  run(`spctl -a -t open --context context:primary-signature -vv "${dmg}"`);
  run(`spctl -a -vv "${app}"`);
}

console.log(`\n✅ ${app}`);
console.log(`   ${capture(`du -sh "${app}"`).trim()}`);
for (const f of fs.readdirSync("release").filter((n) => n.endsWith(".dmg"))) {
  console.log(`✅ release/${f} (${capture(`du -sh "release/${f}"`).trim().split(/\s+/)[0]})`);
}
