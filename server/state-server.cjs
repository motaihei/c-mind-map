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
            notes: "初回ヒアリングで出た課題と、次に深掘りする観点を残すためのメモです。",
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
              {
                id: "node",
                label: "ノード編集",
                detail: "追加と名称変更",
                children: [
                  {
                    id: "node-long-label",
                    label: "長い名称の検証ノード",
                    detail: "ツリーと放射状表示でラベル省略や選択時の見え方を確認する",
                  },
                  {
                    id: "node-detail-long",
                    label: "長文説明",
                    detail: "詳細欄に長めの文章を入れたとき、ノード内表示とプロパティ欄の読みやすさを確認するためのサンプル",
                    notes: "説明文の折り返し、一覧表示、Markdown出力での扱いを確認する。",
                  },
                ],
              },
              {
                id: "link",
                label: "接続線",
                detail: "親子を見せる",
                children: [
                  { id: "link-cross-ref", label: "複数種類の関連線", detail: "参照と依存の違い" },
                  { id: "link-done-sample", label: "完了済み依存確認", detail: "完了状態の見た目", completed: true },
                ],
              },
            ],
          },
          {
            id: "output",
            label: "出力",
            detail: "共有と保存",
            children: [
              {
                id: "file",
                label: "ファイル保存",
                detail: "ローカル管理",
                children: [
                  {
                    id: "file-local-policy",
                    label: "保存先ルール",
                    detail: "ローカル保存と作業フォルダーを分ける",
                    attachments: [
                      { type: "file", path: "サンプル/保存方針.md", name: "保存方針.md" },
                      { type: "folder", path: "サンプル/出力フォルダー", name: "出力フォルダー" },
                    ],
                  },
                  {
                    id: "file-history-notes",
                    label: "履歴メモ",
                    detail: "自動保存の確認",
                    notes: "保存失敗時の復元手順と、差分確認の観点をここに残す。",
                  },
                ],
              },
              {
                id: "export",
                label: "画像出力",
                detail: "PNG / SVG",
                children: [
                  { id: "export-png", label: "PNG出力設定", detail: "余白と倍率" },
                  { id: "export-markdown", label: "Markdown構造化出力", detail: "階層番号と状態" },
                ],
              },
              {
                id: "attachment-samples",
                label: "紐づきファイルサンプル",
                detail: "複数種類の添付確認",
                notes: "ローカルファイル、URL、フォルダーを混ぜて、詳細パネルと右クリックメニューの挙動を確認する。",
                attachments: [
                  { type: "file", path: "サンプル/添付サンプル.md", name: "添付サンプル.md" },
                  { type: "file", path: "サンプル/添付サンプル.txt", name: "添付サンプル.txt" },
                  { type: "file", path: "サンプル/添付サンプル.xlsx", name: "添付サンプル.xlsx" },
                  { type: "file", path: "サンプル/添付サンプル.bin", name: "添付サンプル.bin" },
                  { type: "url", url: "https://example.com/specification", name: "仕様確認URL" },
                  { type: "url", url: "https://example.com/review-notes", name: "レビュー記録URL" },
                  { type: "folder", path: "サンプル/関連資料", name: "関連資料フォルダー" },
                  { type: "folder", path: "サンプル/画像素材", name: "画像素材フォルダー" },
                ],
                children: [
                  { id: "attachment-local-files", label: "ローカル複数ファイル", detail: "文書と表計算を混在" },
                  { id: "attachment-reference-urls", label: "参照URL", detail: "外部仕様とレビュー" },
                  { id: "attachment-folders", label: "関連フォルダー", detail: "資料と素材置き場" },
                ],
              },
            ],
          },
          {
            id: "view",
            label: "表示",
            detail: "切り替え可能",
            children: [
              {
                id: "radial",
                label: "放射状",
                detail: "周囲に広げる",
                children: [{ id: "radial-density", label: "密集時の余白確認", detail: "重なり回避" }],
              },
              {
                id: "tree",
                label: "右下ツリー",
                detail: "階層を読む",
                children: [
                  { id: "tree-list-row", label: "一覧行の階層ガイド", detail: "罫線と番号" },
                  { id: "tree-deep-branch", label: "深い枝の表示", detail: "孫ノード以降の確認" },
                ],
              },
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
