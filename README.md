# C Mind Map

C Mind Map は、ローカルで使うデスクトップ向けマインドマップツールです。
ノードの階層整理、表示モード切り替え、ローカルファイルや URL の紐づけ、Markdown 出力を 1 つの画面で扱えます。

## 画面

### ライトモード

![ライトモード](output/playwright/light-mode.png)

### ダークモード

![ダークモード](output/playwright/dark-mode.png)

### ネオンモード

![ネオンモード](output/playwright/neon-mode.png)

### 階層表示

![階層表示](output/playwright/tree-list-view.png)

## 主な機能

- 右下ツリー表示、放射状表示、階層表示の切り替え。
- ルートタブ単位でのマップ管理。
- ノードの追加、名称変更、削除、折りたたみ、完了状態の切り替え。
- プロパティ、追加情報、備考の編集。
- ローカルファイル、フォルダー、URL の紐づけ。
- 構造化 Markdown の出力。
- ライト、ダーク、ネオンのテーマ切り替え。
- SQLite によるローカル状態保存。

## ダウンロード

最新版は GitHub Releases から取得できます。

- [C Mind Map 0.1.0](https://github.com/motaihei/c-mind-map/releases/tag/v0.1.0)

Windows x64 では、`C-Mind-Map-0.1.0-portable-win32-x64.zip` をダウンロードしてください。
ZIP を任意のフォルダーに展開し、`起動.cmd` または `C Mind Map.exe` を実行します。

## データ保存

ポータブル版の状態データは、展開先フォルダー内の `resources/app/database/c-mind-map.sqlite` に保存されます。
別の PC へ移す場合は、展開したフォルダーごとコピーしてください。

## 開発環境での起動

Node.js と npm が必要です。

```powershell
npm install
npm run dev
```

別のターミナルで Electron を起動します。

```powershell
npm run electron
```

Windows では `起動.cmd` から開発サーバーと Electron をまとめて起動できます。

## ビルド

```powershell
npm run build
```

## テスト

```powershell
npm run test:e2e
```

## リリース検証

`v0.1.0` のポータブル版では次を確認済みです。

- `npm run build` 成功。
- `npm run test:e2e` 66 件成功。
- ポータブル版の起動確認。
- `http://127.0.0.1:5174/health` の応答確認。
