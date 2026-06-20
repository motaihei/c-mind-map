const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const host = process.env.C_MIND_MAP_STATE_HOST || "127.0.0.1";
const port = Number(process.env.C_MIND_MAP_STATE_PORT || 5174);
const databaseDir = path.resolve(__dirname, "../database");
const databasePath = path.join(databaseDir, "c-mind-map.sqlite");
const defaultState = JSON.stringify({
  maps: [
    {
      id: "map-1",
      title: "新しい構想",
      root: {
        id: "root",
        label: "新しい構想",
        detail: "中心テーマ",
        children: [
          {
            id: "research",
            label: "調査",
            detail: "利用者と課題",
            children: [
              { id: "persona", label: "利用者像", detail: "誰が使うか" },
              { id: "scene", label: "利用場面", detail: "いつ開くか" },
            ],
          },
          {
            id: "structure",
            label: "構造",
            detail: "ノードと関係",
            children: [
              { id: "node", label: "ノード編集", detail: "追加と名称変更" },
              { id: "link", label: "接続線", detail: "親子を見せる" },
            ],
          },
          {
            id: "output",
            label: "出力",
            detail: "共有と保存",
            children: [
              { id: "file", label: "ファイル保存", detail: "ローカル管理" },
              { id: "export", label: "画像出力", detail: "PNG / SVG" },
              {
                id: "attachment-samples",
                label: "紐づきファイルサンプル",
                detail: "4種類の添付確認",
                attachments: [
                  { type: "file", path: "サンプル/添付サンプル.md", name: "添付サンプル.md" },
                  { type: "file", path: "サンプル/添付サンプル.txt", name: "添付サンプル.txt" },
                  { type: "file", path: "サンプル/添付サンプル.xlsx", name: "添付サンプル.xlsx" },
                  { type: "file", path: "サンプル/添付サンプル.bin", name: "添付サンプル.bin" },
                ],
              },
            ],
          },
          {
            id: "view",
            label: "表示",
            detail: "切り替え可能",
            children: [
              { id: "radial", label: "放射状", detail: "周囲に広げる" },
              { id: "tree", label: "右下ツリー", detail: "階層を読む" },
            ],
          },
        ],
      },
    },
  ],
  archivedMaps: [],
  activeMapId: "map-1",
  layoutMode: "tree",
  selectedId: "root",
  collapsedNodeIds: [],
  canvasView: { x: 0, y: 0, scale: 1 },
  workbenchWidths: { outline: 246, property: 276, canvas: 420, notes: 320 },
  detailPanelCollapsed: { property: false, files: false, children: false },
});

fs.mkdirSync(databaseDir, { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state_json TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const existing = db.prepare("SELECT COUNT(*) AS count FROM app_state WHERE id = 1").get();
if (!existing || existing.count === 0) {
  db.prepare("INSERT INTO app_state (id, state_json, revision, updated_at) VALUES (1, ?, 1, ?)").run(
    defaultState,
    new Date().toISOString(),
  );
}

const clients = new Set();

function readState() {
  const row = db.prepare("SELECT state_json, revision, updated_at FROM app_state WHERE id = 1").get();
  return {
    state: JSON.parse(row.state_json),
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

function writeState(state) {
  const current = readState();
  const revision = current.revision + 1;
  const updatedAt = new Date().toISOString();
  db.prepare("UPDATE app_state SET state_json = ?, revision = ?, updated_at = ? WHERE id = 1").run(
    JSON.stringify(state),
    revision,
    updatedAt,
  );
  return { state, revision, updatedAt };
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5_000_000) {
        request.destroy(new Error("Request body too large."));
      }
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function broadcast(payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    client.write(data);
  }
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${host}:${port}`);

    if (request.method === "OPTIONS") {
      sendJson(response, 204, {});
      return;
    }

    if (request.method === "GET" && url.pathname === "/health") {
      sendJson(response, 200, { ok: true, databasePath });
      return;
    }

    if (request.method === "GET" && url.pathname === "/state") {
      sendJson(response, 200, readState());
      return;
    }

    if (request.method === "PUT" && url.pathname === "/state") {
      const body = await readBody(request);
      const parsed = JSON.parse(body || "{}");
      const saved = writeState(parsed.state ?? parsed);
      broadcast({ type: "state", ...saved });
      sendJson(response, 200, saved);
      return;
    }

    if (request.method === "POST" && url.pathname === "/reset") {
      const saved = writeState(JSON.parse(defaultState));
      broadcast({ type: "state", ...saved });
      sendJson(response, 200, saved);
      return;
    }

    if (request.method === "GET" && url.pathname === "/events") {
      response.writeHead(200, {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
      });
      response.write(`data: ${JSON.stringify({ type: "state", ...readState() })}\n\n`);
      clients.add(response);
      request.on("close", () => {
        clients.delete(response);
      });
      return;
    }

    sendJson(response, 404, { ok: false, error: "Not found." });
  } catch (error) {
    sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(port, host, () => {
  console.log(`C Mind Map state server listening on http://${host}:${port}`);
  console.log(`SQLite database: ${databasePath}`);
});
