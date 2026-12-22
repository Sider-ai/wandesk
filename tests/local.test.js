import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "wandesk-test-"));
const app = (id, file) => path.join(home, "apps", id, file);
let child, port;
async function start() {
  child = spawn(process.execPath, ["--import", "tsx", "kernel/index.ts"], {
    env: { ...process.env, WANDESK_HOME: home, WANDESK_PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [line] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Kernel exited");
    }),
  ]);
  port = Number(String(line).trim().split(":").pop());
}
async function stop() {
  if (child.exitCode === null && !child.signalCode) {
    child.kill();
    await once(child, "exit");
  }
}
before(start);
after(async () => {
  await stop();
  fs.rmSync(home, { recursive: true, force: true });
});
function request(url, body, id, headers = {}) {
  const data = body === undefined ? "" : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        host: "127.0.0.1",
        port,
        path: url,
        method: data ? "POST" : "GET",
        headers: {
          host: (id ? id + ".localhost" : "127.0.0.1") + ":" + port,
          "content-length": Buffer.byteLength(data),
          ...headers,
        },
      },
      (res) => {
        let text = "";
        res
          .setEncoding("utf8")
          .on("data", (s) => (text += s))
          .on("end", () =>
            resolve({
              status: res.statusCode,
              text,
              json: () => JSON.parse(text),
            }),
          );
      },
    );
    r.on("error", reject).end(data);
  });
}
const desktop = (p, b) => request("/api/desktop/" + p, b);
test("local catalog and isolated prebuilt entries", async () => {
  const me = (await desktop("me")).json();
  assert.equal(me.user.id, "local");
  assert.equal(me.hosted_apps.length, 16);
  for (const { id } of me.hosted_apps) {
    const r = await request("/apps/" + id + "/", undefined, id);
    assert.equal(r.status, 200, id);
    assert.match(r.text, /wandesk-sdk.js/);
    for (const [, file] of r.text.matchAll(/<script[^>]+src="([^"]+)"/g)) {
      if (file.startsWith("http") || file.includes("wandesk-sdk")) continue;
      const u = new URL(file, "http://localhost/apps/" + id + "/");
      assert.equal(
        (await request(u.pathname, undefined, id)).status,
        200,
        id + file,
      );
    }
  }
});
test("restart preserves edits and does not restore deleted files", async () => {
  const file = app("weather", "index.html");
  const orig = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, orig.replace("</title>", " edited</title>"));
  fs.unlinkSync(app("weather", "APP.md"));
  await stop();
  await start();
  assert.match(fs.readFileSync(file, "utf8"), /edited<\/title>/);
  assert.ok(!fs.existsSync(app("weather", "APP.md")));
});
test("publish, failed compilation, corrupt manifest isolation and reset", async () => {
  const url = "apps/weather/";
  assert.equal((await desktop(url + "rebuild")).status, 405);
  assert.equal((await desktop(url + "rebuild", {})).status, 200);
  const page = () => request("/", undefined, "weather");
  assert.match((await page()).text, /edited<\/title>/);
  const broken = app("weather", "src/main.tsx");
  const origMain = fs.readFileSync(broken, "utf8");
  fs.writeFileSync(broken, "const =");
  assert.equal((await desktop(url + "rebuild", {})).status, 400);
  assert.match((await page()).text, /edited<\/title>/);
  fs.writeFileSync(broken, origMain);
  fs.writeFileSync(app("weather", "app.json"), "{");
  assert.equal((await desktop("me")).json().hosted_apps.length, 15);
  assert.equal((await desktop(url + "reset", {})).status, 200);
  assert.doesNotMatch((await page()).text, /edited<\/title>/);
});
test("app origins, token and SQLite boundaries", async () => {
  assert.equal((await request("/api/syscall/activity", {})).status, 401);
  assert.equal(
    (await request("/api/desktop/me", undefined, "notes")).status,
    404,
  );
  assert.equal(
    (
      await request("/api/desktop/me", undefined, undefined, {
        origin: "https://example.org",
      })
    ).status,
    403,
  );
  const sql = (id, sql) => desktop("apps/" + id + "/db", { sql });
  assert.equal(
    (await sql("notes", "CREATE TABLE sample(value TEXT)")).status,
    200,
  );
  assert.equal((await sql("contacts", "SELECT * FROM sample")).status, 400);
  assert.equal((await sql("notes", "ATTACH DATABASE ? AS other")).status, 400);
});
test("Python proxy, authenticated callback, crash restart and persistence", async () => {
  fs.cpSync("examples/py-workbench", path.join(home, "apps", "py-workbench"), {
    recursive: true,
  });
  const py = (p, b) => request("/api/" + p, b, "py-workbench");
  const [a, b] = await Promise.all([py("health"), py("health")]);
  const pid = a.json().pid;
  assert.ok(pid > 0);
  assert.equal(pid, b.json().pid);
  const saved = (await py("notes", { text: "你好" })).json();
  assert.equal(saved.text, "你好");
  assert.equal(
    (await desktop("tasks/" + saved.task_id)).json().task.app_id,
    "py-workbench",
  );
  process.kill(pid, "SIGKILL");
  for (
    let i = 0;
    i < 50 && (await desktop("apps/py-workbench/logs")).json().pid;
    i++
  )
    await sleep(30);
  assert.notEqual((await py("health")).json().pid, pid);
  assert.deepEqual((await py("notes")).json().items, ["你好"]);
});
test(
  "every source tree rebuilds outside the repository",
  { timeout: 240000 },
  async () => {
    for (const { id } of (await desktop("me")).json().hosted_apps) {
      const r = await desktop("apps/" + id + "/rebuild", {});
      assert.equal(r.status, 200, id + " " + r.text.slice(0, 1500));
      assert.equal((await request("/", undefined, id)).status, 200, id);
    }
  },
);
test("BYOK settings hide keys and Python uses the local model gateway", async () => {
  let auth;
  const provider = http.createServer((req, res) => {
    auth = req.headers.authorization;
    res.end(
      JSON.stringify({
        output: [{ type: "message", content: [{ text: "summary" }] }],
      }),
    );
  });
  await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + port + "/api/desktop/services/llm";
    const r = await fetch(url, {
      method: "PUT",
      body: JSON.stringify({
        url: "http://127.0.0.1:" + provider.address().port + "/v1/responses",
        api_key: "local-test-token",
        model: "test",
      }),
    });
    assert.equal(r.status, 200);
    assert.doesNotMatch(await r.text(), /local-test-token/);
    assert.equal(
      (
        await request("/api/summarize", { text: "hello" }, "py-workbench")
      ).json().text,
      "summary",
    );
    assert.equal(auth, "Bearer local-test-token");
  } finally {
    provider.close();
  }
});
test("assistant discovers the profile, edits and rebuilds an app through its tool", async () => {
  const calls = [
    { action: "read", path: "src/index.html" },
    {
      action: "write",
      path: "src/index.html",
      content: "<h1>New version</h1>",
    },
    { action: "rebuild" },
  ];
  const requests = [];
  const provider = http.createServer(async (req, res) => {
    let input = "";
    for await (const chunk of req) input += chunk;
    requests.push(JSON.parse(input));
    const next = calls.shift();
    res.end(
      JSON.stringify({
        output: [
          next
            ? {
                type: "function_call",
                name: "app_source",
                arguments: JSON.stringify({ ...next, app_id: "py-workbench" }),
              }
            : { type: "message", content: [{ text: "done" }] },
        ],
      }),
    );
  });
  await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
  try {
    await fetch("http://127.0.0.1:" + port + "/api/desktop/services/llm", {
      method: "PUT",
      body: JSON.stringify({
        url: "http://127.0.0.1:" + provider.address().port + "/v1/responses",
        api_key: "test",
      }),
    });
    const { session } = (await desktop("sessions", { title: "edit" })).json();
    const route = "sessions/" + session.id + "/messages";
    await desktop(route, { text: "Edit py-workbench and rebuild it" });
    for (let n = 0; n < 100; n++) {
      if ((await desktop(route)).json().snapshot.status === "idle") break;
      await sleep(50);
    }
    assert.equal(requests.length, 4);
    assert.ok(requests[0].instructions.includes(path.join(home, "apps")));
    assert.ok(requests[0].tools.some((t) => t.name === "app_source"));
    assert.match((await request("/", undefined, "py-workbench")).text, /New version/);
  } finally {
    provider.close();
  }
});
