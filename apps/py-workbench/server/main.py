"""Standard library backend. The token stays in this process."""
import json
import os
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen

store = Path(os.environ["WANDESK_DATA_DIR"]) / "notes.sqlite"
with sqlite3.connect(store) as db:
    db.execute("CREATE TABLE IF NOT EXISTS notes(text TEXT)")


def syscall(name, payload):
    request = Request(os.environ["WANDESK_KERNEL_URL"] + "/api/syscall/" + name,
                      json.dumps(payload).encode(), headers={
                          "Authorization": "Bearer " + os.environ["WANDESK_APP_TOKEN"],
                          "Content-Type": "application/json"})
    with urlopen(request, timeout=125) as response:
        return json.load(response)


class Handler(BaseHTTPRequestHandler):
    def reply(self, value, status=200):
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/health":
            return self.reply({"pid": os.getpid(), "app": os.environ["WANDESK_APP_ID"]})
        if self.path != "/api/notes":
            return self.reply({"error": "Not found"}, 404)
        with sqlite3.connect(store) as conn:
            self.reply({"items": [r[0] for r in conn.execute(
                "SELECT text FROM notes ORDER BY rowid DESC LIMIT 100")]})

    def do_POST(self):
        try:
            text = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["text"]
            if self.path == "/api/summarize":
                return self.reply(syscall("ai", {"prompt": "Summarize this text:\n" + text}))
            if self.path != "/api/notes":
                return self.reply({"error": "Not found"}, 404)
            with sqlite3.connect(store) as conn:
                conn.execute("INSERT INTO notes VALUES(?)", (text,))
            self.reply(syscall("activity", {"title": "Saved Python note", "text": text}))
        except Exception as error:
            self.reply({"error": str(error)}, 400)


ThreadingHTTPServer(("127.0.0.1", int(os.environ["PORT"])), Handler).serve_forever()
