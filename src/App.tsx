import {
  AlignLeft,
  Archive,
  Check,
  CircleDot,
  Copy,
  ExternalLink,
  FileText,
  FolderKanban,
  FolderOpen,
  FolderTree,
  Maximize2,
  Minimize2,
  ListTree,
  Moon,
  Orbit,
  Paperclip,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Sparkles,
  SquarePen,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { KeyboardEvent } from "react";
import type { PointerEvent } from "react";
import type { MouseEvent } from "react";
import type { WheelEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

type LayoutMode = "radial" | "tree" | "table";
type ThemeMode = "light" | "dark" | "neon";
type CopyField = "property-name" | "property-detail" | "node-notes";

const tableNameColumnMinWidth = 180;
const tableNameColumnMaxWidth = 520;
const tableNameColumnDefaultWidth = 260;
const canvasZoomStep = 0.05;

type MindNode = {
  id: string;
  label: string;
  detail: string;
  completed?: boolean;
  notes?: string;
  attachments?: NodeAttachment[];
  children?: MindNode[];
};

type FileAttachment = {
  type: "file";
  path: string;
  name: string;
};

type FolderAttachment = {
  type: "folder";
  path: string;
  name: string;
};

type UrlAttachment = {
  type: "url";
  url: string;
  name: string;
};

type NodeAttachment = FileAttachment | FolderAttachment | UrlAttachment;

type StoredAttachment = {
  type?: string;
  path?: string;
  url?: string;
  name: string;
};

type PositionedNode = MindNode & {
  x: number;
  y: number;
  depth: number;
  index: number;
};

type Edge = {
  from: PositionedNode;
  to: PositionedNode;
};

type NormalEdgePath = {
  key: string;
  d: string;
  kind: "single" | "shared-tree" | "radial";
};

type CanvasView = {
  x: number;
  y: number;
  scale: number;
};

type CanvasViewportSize = {
  width: number;
  height: number;
};

type WorkbenchWidths = {
  outline: number;
  property: number;
  canvas: number;
  notes: number;
};

type WorkbenchPanelId = keyof WorkbenchWidths;

type WorkbenchPanelVisibility = Record<WorkbenchPanelId, boolean>;

type ResizeHandle = {
  left: WorkbenchPanelId;
  right: WorkbenchPanelId;
};

const workbenchPanelOrder: WorkbenchPanelId[] = ["outline", "canvas", "property", "notes"];
const workbenchPanelGridColumns: Record<WorkbenchPanelId, number> = {
  outline: 1,
  canvas: 2,
  property: 3,
  notes: 4,
};

type DetailPanelId = "property" | "files" | "children";

type DetailPanelCollapsedState = Record<DetailPanelId, boolean>;

type NeonSettings = {
  nodeBorderColor: string;
  selectedNodeBorderColor: string;
  edgeColor: string;
  edgeBrightness: number;
  edgeOpacity: number;
  selectionFlowColor: string;
  selectionGlowColor: string;
  selectionFlowBrightness: number;
  selectionFlowOpacity: number;
  incompleteOrbitColor: string;
  incompleteOrbitBrightness: number;
  incompleteOrbitOpacity: number;
  incompleteOrbitSpeed: number;
  completedOrbitColor: string;
  completedOrbitBrightness: number;
  completedOrbitOpacity: number;
  completedOrbitSpeed: number;
};

type NeonColorSettingKey =
  | "nodeBorderColor"
  | "selectedNodeBorderColor"
  | "edgeColor"
  | "selectionFlowColor"
  | "selectionGlowColor"
  | "incompleteOrbitColor"
  | "completedOrbitColor";

type NeonNumberSettingKey = Exclude<keyof NeonSettings, NeonColorSettingKey>;

type NeonColorPreset = {
  name: string;
  color: string;
};

type ContextMenuState = {
  nodeId: string;
  x: number;
  y: number;
} | null;

type FileMenuState = {
  nodeId: string;
  file: NodeAttachment;
  x: number;
  y: number;
} | null;

type RootTabMenuState = {
  mapId: string;
  x: number;
  y: number;
} | null;

type NeonWave = {
  id: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
  gridX: number;
  gridY: number;
  gridWidth: number;
  gridHeight: number;
  kind: "add" | "remove" | "toggle" | "complete" | "click";
};

type NeonCompletionPulse = {
  id: number;
  edgeKey: string;
  path: string;
  depth: number;
};

type NeonSelectionEdge = {
  edgeKey: string;
  path: string;
  depth: number;
};

type MindMapTab = {
  id: string;
  title: string;
  root: MindNode;
};

type PersistedAppState = {
  maps: MindMapTab[];
  archivedMaps: MindMapTab[];
  activeMapId: string;
  layoutMode: LayoutMode;
  selectedId: string;
  collapsedNodeIds: string[];
  canvasView: CanvasView;
  workbenchWidths: WorkbenchWidths;
  workbenchPanelVisibility: WorkbenchPanelVisibility;
  detailPanelCollapsed: DetailPanelCollapsedState;
};

const baseMap: MindNode = {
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
};

const maxNodeLabelLength = 20;
const maxNodeDetailLength = 100;
const nodeWidth = 216;
const nodeHeight = 44;
const radialMinNodeWidth = 150;
const radialNodeHeight = 48;
const radialNodePaddingX = 16;
const radialTextX = 30;
const radialLabelCharWidth = 11;
const radialDetailCharWidth = 8;
const radialBadgeSize = 12;
const radialBadgeGap = 4;
const radialAttachmentBadgeX = 25;
const radialAttachmentBadgeY = radialNodeHeight - radialBadgeSize - 7;
const treeTextX = 20;
const treeBadgeSize = 12;
const treeBadgeGap = 3;
const treeAttachmentBadgeX = 5;
const treeAttachmentBadgeY = nodeHeight - treeBadgeSize - 5;
const nodeTextBadgeGap = 5;
const nodeAddButtonSize = 15;
const nodeAddButtonGap = 3;
const neonSelectionRunnerCount = 3;
const treeColumnGap = 256;
const treeRowGap = 60;
const minWorkbenchWidths: WorkbenchWidths = {
  outline: 180,
  property: 220,
  canvas: 360,
  notes: 240,
};
const storageKey = "c-mind-map:state:v1";
const themeStorageKey = "c-mind-map:theme:v1";
const neonSettingsStorageKey = "c-mind-map:neon-settings:v1";
const stateServerUrl = "http://127.0.0.1:5174";
const defaultNeonSettings: NeonSettings = {
  nodeBorderColor: "#28efff",
  selectedNodeBorderColor: "#7ef7ff",
  edgeColor: "#28efff",
  edgeBrightness: 1,
  edgeOpacity: 1,
  selectionFlowColor: "#e6ffff",
  selectionGlowColor: "#ff4fd8",
  selectionFlowBrightness: 1,
  selectionFlowOpacity: 1,
  incompleteOrbitColor: "#ff1852",
  incompleteOrbitBrightness: 1,
  incompleteOrbitOpacity: 1,
  incompleteOrbitSpeed: 1,
  completedOrbitColor: "#e6ffff",
  completedOrbitBrightness: 1,
  completedOrbitOpacity: 1,
  completedOrbitSpeed: 1,
};

const neonColorPresets: NeonColorPreset[] = [
  { name: "シアン", color: "#28efff" },
  { name: "ライトシアン", color: "#7ef7ff" },
  { name: "エレクトリックブルー", color: "#2f7dff" },
  { name: "バイオレット", color: "#8f5bff" },
  { name: "マゼンタ", color: "#ff4fd8" },
  { name: "ホットピンク", color: "#ff2f87" },
  { name: "ネオンレッド", color: "#ff1852" },
  { name: "オレンジ", color: "#ff7a1a" },
  { name: "アンバー", color: "#ffd35a" },
  { name: "ライム", color: "#a6ff4d" },
  { name: "ミント", color: "#66ffd1" },
  { name: "アイスホワイト", color: "#e6ffff" },
];
const defaultDetailPanelCollapsed: DetailPanelCollapsedState = {
  property: false,
  files: false,
  children: false,
};

function layoutStatusLabel(layoutMode: LayoutMode) {
  return layoutMode === "table" ? "階層表示" : layoutMode;
}

function pseudoRandomUnit(seed: number) {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

function clampText(value: string, maxLength: number) {
  return Array.from(value).slice(0, maxLength).join("");
}

function nodeDisplayLabel(node: MindNode) {
  return clampText(node.label, maxNodeLabelLength);
}

function nodeDisplayDetail(node: MindNode) {
  return clampText(node.detail, maxNodeDetailLength);
}

function flattenNodes(root: MindNode) {
  const rows: Array<
    MindNode & {
      depth: number;
      order: number;
      structuralId: string;
      parentId?: string;
      treeGuideContinuations: boolean[];
    }
  > = [];
  let order = 0;

  const visit = (
    node: MindNode,
    depth: number,
    structuralId: string,
    treeGuideContinuations: boolean[],
    parentId?: string,
  ) => {
    rows.push({ ...node, depth, order, structuralId, parentId, treeGuideContinuations });
    order += 1;
    node.children?.forEach((child, index, siblings) => {
      const hasFollowingSibling = index < siblings.length - 1;
      visit(child, depth + 1, `${structuralId}.${index + 1}`, [...treeGuideContinuations, hasFollowingSibling], node.id);
    });
  };

  visit(root, 0, "1", []);
  return rows;
}

function filterVisibleTree(root: MindNode, collapsedNodeIds: Set<string>): MindNode {
  return {
    ...root,
    children: collapsedNodeIds.has(root.id)
      ? undefined
      : root.children?.map((node) => filterVisibleTree(node, collapsedNodeIds)),
  };
}

function findNode(root: MindNode, nodeId: string): MindNode | undefined {
  if (root.id === nodeId) {
    return root;
  }

  for (const child of root.children ?? []) {
    const result = findNode(child, nodeId);
    if (result) {
      return result;
    }
  }

  return undefined;
}

function collectDescendantIds(root: MindNode): string[] {
  return (root.children ?? []).flatMap((child) => [child.id, ...collectDescendantIds(child)]);
}

function collectDescendantDepths(root: MindNode) {
  const depths = new Map<string, number>();

  const visit = (node: MindNode, depth: number) => {
    depths.set(node.id, depth);
    node.children?.forEach((child) => visit(child, depth + 1));
  };

  visit(root, 0);
  return depths;
}

function defaultAppState(): PersistedAppState {
  return {
    maps: [{ id: "map-1", title: baseMap.label, root: baseMap }],
    archivedMaps: [],
    activeMapId: "map-1",
    layoutMode: "tree",
    selectedId: "root",
    collapsedNodeIds: [],
    canvasView: { x: 0, y: 0, scale: 1 },
    workbenchWidths: {
      outline: 246,
      property: 276,
      canvas: 420,
      notes: 320,
    },
    workbenchPanelVisibility: {
      outline: true,
      property: true,
      canvas: true,
      notes: true,
    },
    detailPanelCollapsed: defaultDetailPanelCollapsed,
  };
}

function isLayoutMode(value: unknown): value is LayoutMode {
  return value === "radial" || value === "tree" || value === "table";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeCanvasView(value: unknown, fallback: CanvasView): CanvasView {
  if (!value || typeof value !== "object") {
    return fallback;
  }

  const candidate = value as Partial<CanvasView>;
  return {
    x: isFiniteNumber(candidate.x) ? candidate.x : fallback.x,
    y: isFiniteNumber(candidate.y) ? candidate.y : fallback.y,
    scale: isFiniteNumber(candidate.scale) ? Math.min(2.4, Math.max(0.4, candidate.scale)) : fallback.scale,
  };
}

function normalizeWorkbenchWidths(value: unknown, fallback: WorkbenchWidths): WorkbenchWidths {
  if (!value || typeof value !== "object") {
    return fallback;
  }

  const candidate = value as Partial<WorkbenchWidths>;
  return {
    outline: Math.max(minWorkbenchWidths.outline, isFiniteNumber(candidate.outline) ? candidate.outline : fallback.outline),
    property: Math.max(minWorkbenchWidths.property, isFiniteNumber(candidate.property) ? candidate.property : fallback.property),
    canvas: Math.max(minWorkbenchWidths.canvas, isFiniteNumber(candidate.canvas) ? candidate.canvas : fallback.canvas),
    notes: Math.max(minWorkbenchWidths.notes, isFiniteNumber(candidate.notes) ? candidate.notes : fallback.notes),
  };
}

function normalizeWorkbenchPanelVisibility(value: unknown): WorkbenchPanelVisibility {
  const fallback = defaultAppState().workbenchPanelVisibility;
  if (!value || typeof value !== "object") {
    return fallback;
  }

  const candidate = value as Partial<WorkbenchPanelVisibility>;
  return {
    outline: typeof candidate.outline === "boolean" ? candidate.outline : fallback.outline,
    property: typeof candidate.property === "boolean" ? candidate.property : fallback.property,
    canvas: typeof candidate.canvas === "boolean" ? candidate.canvas : fallback.canvas,
    notes: typeof candidate.notes === "boolean" ? candidate.notes : fallback.notes,
  };
}

function normalizeDetailPanelCollapsed(value: unknown): DetailPanelCollapsedState {
  if (!value || typeof value !== "object") {
    return defaultDetailPanelCollapsed;
  }

  const candidate = value as Partial<DetailPanelCollapsedState>;
  return {
    property: Boolean(candidate.property),
    files: Boolean(candidate.files),
    children: Boolean(candidate.children),
  };
}

function workbenchPanelLabel(panelId: WorkbenchPanelId) {
  if (panelId === "outline") {
    return "アウトライン";
  }
  if (panelId === "canvas") {
    return "キャンバス";
  }
  if (panelId === "property") {
    return "プロパティ";
  }
  return "追加情報・備考";
}

function resizeHandleTestId(handle: ResizeHandle) {
  if (handle.left === "outline" && handle.right === "canvas") {
    return "resize-outline-property";
  }
  if (handle.left === "canvas" && handle.right === "property") {
    return "resize-property-canvas";
  }
  if (handle.left === "property" && handle.right === "notes") {
    return "resize-canvas-notes";
  }
  return `resize-${handle.left}-${handle.right}`;
}

function resizeHandleClassName(handle: ResizeHandle) {
  if (handle.left === "outline" && handle.right === "canvas") {
    return "outline-property";
  }
  if (handle.left === "canvas" && handle.right === "property") {
    return "property-canvas";
  }
  if (handle.left === "property" && handle.right === "notes") {
    return "canvas-notes";
  }
  return "dynamic";
}

function normalizePersistedState(value: unknown): PersistedAppState {
  const fallback = defaultAppState();
  if (!value || typeof value !== "object") {
    return fallback;
  }

  const candidate = value as Partial<PersistedAppState>;
  const maps = Array.isArray(candidate.maps) && candidate.maps.length > 0 ? candidate.maps : fallback.maps;
  const archivedMaps = Array.isArray(candidate.archivedMaps) ? candidate.archivedMaps : fallback.archivedMaps;
  const activeMapId =
    typeof candidate.activeMapId === "string" && maps.some((mapTab) => mapTab.id === candidate.activeMapId)
      ? candidate.activeMapId
      : maps[0].id;
  const selectedId = typeof candidate.selectedId === "string" ? candidate.selectedId : maps[0].root.id;

  return {
    maps,
    archivedMaps,
    activeMapId,
    layoutMode: isLayoutMode(candidate.layoutMode) ? candidate.layoutMode : fallback.layoutMode,
    selectedId,
    collapsedNodeIds: Array.isArray(candidate.collapsedNodeIds)
      ? candidate.collapsedNodeIds.filter((id): id is string => typeof id === "string")
      : fallback.collapsedNodeIds,
    canvasView: normalizeCanvasView(candidate.canvasView, fallback.canvasView),
    workbenchWidths: normalizeWorkbenchWidths(candidate.workbenchWidths, fallback.workbenchWidths),
    workbenchPanelVisibility: normalizeWorkbenchPanelVisibility(candidate.workbenchPanelVisibility),
    detailPanelCollapsed: normalizeDetailPanelCollapsed(candidate.detailPanelCollapsed),
  };
}

function loadPersistedAppState(): PersistedAppState {
  if (typeof window === "undefined") {
    return defaultAppState();
  }

  try {
    const savedState = window.localStorage.getItem(storageKey);
    return savedState ? normalizePersistedState(JSON.parse(savedState)) : defaultAppState();
  } catch {
    return defaultAppState();
  }
}

async function fetchSharedAppState(): Promise<{ state: PersistedAppState; revision: number }> {
  const response = await fetch(`${stateServerUrl}/state`);
  if (!response.ok) {
    throw new Error(`State load failed: ${response.status}`);
  }
  const payload = await response.json();
  return {
    state: normalizePersistedState(payload.state),
    revision: Number(payload.revision) || 0,
  };
}

async function saveSharedAppState(state: PersistedAppState): Promise<number> {
  const response = await fetch(`${stateServerUrl}/state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state }),
  });
  if (!response.ok) {
    throw new Error(`State save failed: ${response.status}`);
  }
  const payload = await response.json();
  return Number(payload.revision) || 0;
}

function collectNodeIds(root: MindNode): string[] {
  return [root.id, ...(root.children ?? []).flatMap(collectNodeIds)];
}

function nodeMatchesSearch(node: MindNode, query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return false;
  }

  const values = [node.id, node.label, node.detail, node.notes ?? ""];
  return values.some((value) => value.toLowerCase().includes(normalizedQuery));
}

function treeMatchesSearch(root: MindNode, query: string): boolean {
  return nodeMatchesSearch(root, query) || Boolean(root.children?.some((child) => treeMatchesSearch(child, query)));
}

function nextNumberFromIds(ids: string[], prefix: string, fallback: number) {
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const maxNumber = ids.reduce((maxValue, id) => {
    const match = id.match(pattern);
    return match ? Math.max(maxValue, Number(match[1])) : maxValue;
  }, fallback - 1);
  return maxNumber + 1;
}

function loadPersistedTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }

  const persistedTheme = window.localStorage.getItem(themeStorageKey);
  return persistedTheme === "dark" || persistedTheme === "neon" ? persistedTheme : "light";
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

function normalizeRangeValue(value: unknown, fallback: number, min: number, max: number) {
  const numericValue = typeof value === "string" ? Number(value) : value;
  return isFiniteNumber(numericValue) ? Math.min(max, Math.max(min, numericValue)) : fallback;
}

function normalizeNeonSettings(value: unknown): NeonSettings {
  if (!value || typeof value !== "object") {
    return defaultNeonSettings;
  }

  const candidate = value as Partial<NeonSettings>;
  return {
    nodeBorderColor: isHexColor(candidate.nodeBorderColor)
      ? candidate.nodeBorderColor
      : defaultNeonSettings.nodeBorderColor,
    selectedNodeBorderColor: isHexColor(candidate.selectedNodeBorderColor)
      ? candidate.selectedNodeBorderColor
      : defaultNeonSettings.selectedNodeBorderColor,
    edgeColor: isHexColor(candidate.edgeColor) ? candidate.edgeColor : defaultNeonSettings.edgeColor,
    edgeBrightness: normalizeRangeValue(candidate.edgeBrightness, defaultNeonSettings.edgeBrightness, 0.5, 1.5),
    edgeOpacity: normalizeRangeValue(candidate.edgeOpacity, defaultNeonSettings.edgeOpacity, 0.35, 1),
    selectionFlowColor: isHexColor(candidate.selectionFlowColor)
      ? candidate.selectionFlowColor
      : defaultNeonSettings.selectionFlowColor,
    selectionGlowColor: isHexColor(candidate.selectionGlowColor)
      ? candidate.selectionGlowColor
      : defaultNeonSettings.selectionGlowColor,
    selectionFlowBrightness: normalizeRangeValue(
      candidate.selectionFlowBrightness,
      defaultNeonSettings.selectionFlowBrightness,
      0.5,
      1.5,
    ),
    selectionFlowOpacity: normalizeRangeValue(candidate.selectionFlowOpacity, defaultNeonSettings.selectionFlowOpacity, 0.35, 1),
    incompleteOrbitColor: isHexColor(candidate.incompleteOrbitColor)
      ? candidate.incompleteOrbitColor
      : defaultNeonSettings.incompleteOrbitColor,
    incompleteOrbitBrightness: normalizeRangeValue(
      candidate.incompleteOrbitBrightness,
      defaultNeonSettings.incompleteOrbitBrightness,
      0.5,
      1.5,
    ),
    incompleteOrbitOpacity: normalizeRangeValue(candidate.incompleteOrbitOpacity, defaultNeonSettings.incompleteOrbitOpacity, 0.35, 1),
    incompleteOrbitSpeed: normalizeRangeValue(candidate.incompleteOrbitSpeed, defaultNeonSettings.incompleteOrbitSpeed, 0.5, 2),
    completedOrbitColor: isHexColor(candidate.completedOrbitColor)
      ? candidate.completedOrbitColor
      : defaultNeonSettings.completedOrbitColor,
    completedOrbitBrightness: normalizeRangeValue(
      candidate.completedOrbitBrightness,
      defaultNeonSettings.completedOrbitBrightness,
      0.5,
      1.5,
    ),
    completedOrbitOpacity: normalizeRangeValue(candidate.completedOrbitOpacity, defaultNeonSettings.completedOrbitOpacity, 0.35, 1),
    completedOrbitSpeed: normalizeRangeValue(candidate.completedOrbitSpeed, defaultNeonSettings.completedOrbitSpeed, 0.5, 2),
  };
}

function loadPersistedNeonSettings(): NeonSettings {
  if (typeof window === "undefined") {
    return defaultNeonSettings;
  }

  try {
    const savedSettings = window.localStorage.getItem(neonSettingsStorageKey);
    return savedSettings ? normalizeNeonSettings(JSON.parse(savedSettings)) : defaultNeonSettings;
  } catch {
    return defaultNeonSettings;
  }
}

function areNeonSettingsDefault(settings: NeonSettings) {
  return Object.entries(defaultNeonSettings).every(([key, value]) => {
    const settingValue = settings[key as keyof NeonSettings];
    return typeof value === "string" && typeof settingValue === "string"
      ? settingValue.toLowerCase() === value
      : settingValue === value;
  });
}

function hexToRgbTriplet(hexColor: string) {
  const value = hexColor.slice(1);
  return `${Number.parseInt(value.slice(0, 2), 16)} ${Number.parseInt(value.slice(2, 4), 16)} ${Number.parseInt(value.slice(4, 6), 16)}`;
}

function nextThemeMode(themeMode: ThemeMode): ThemeMode {
  if (themeMode === "light") {
    return "dark";
  }
  if (themeMode === "dark") {
    return "neon";
  }
  return "light";
}

function themeToggleLabel(themeMode: ThemeMode) {
  if (themeMode === "light") {
    return "ダークモードに切り替え";
  }
  if (themeMode === "dark") {
    return "ネオンモードに切り替え";
  }
  return "ライトモードに切り替え";
}

function estimatedTextWidth(value: string, charWidth: number) {
  return value.length * charWidth;
}

function estimatedSvgTextWidth(value: string, fontSize: number, isBold = false) {
  return Array.from(value).reduce((width, character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    const isAscii = codePoint <= 0x007f;
    const isHalfWidthKana = codePoint >= 0xff61 && codePoint <= 0xff9f;
    const widthRatio = isAscii || isHalfWidthKana ? 0.58 : 1;
    return width + fontSize * widthRatio * (isBold ? 1.06 : 1);
  }, 0);
}

function truncateSvgText(value: string, maxWidth: number, fontSize: number, isBold = false) {
  if (maxWidth <= 0) {
    return "";
  }

  if (estimatedSvgTextWidth(value, fontSize, isBold) <= maxWidth) {
    return value;
  }

  const ellipsis = "...";
  const ellipsisWidth = estimatedSvgTextWidth(ellipsis, fontSize, isBold);
  if (ellipsisWidth >= maxWidth) {
    return "";
  }

  let result = "";
  for (const character of Array.from(value)) {
    const candidate = `${result}${character}`;
    if (estimatedSvgTextWidth(candidate, fontSize, isBold) + ellipsisWidth > maxWidth) {
      break;
    }
    result = candidate;
  }

  return `${result}${ellipsis}`;
}

function radialNodeWidth(node: MindNode) {
  const hasAttachment = Boolean(node.attachments?.length);
  const hasChildren = Boolean(node.children?.length);
  const detailX = hasAttachment ? radialAttachmentBadgeX + radialBadgeSize + radialBadgeGap : radialTextX;
  const labelWidth = radialTextX + estimatedTextWidth(nodeDisplayLabel(node), radialLabelCharWidth);
  const detailWidth = detailX + estimatedTextWidth(nodeDisplayDetail(node), radialDetailCharWidth);
  const badgeWidth = hasChildren ? radialBadgeSize + radialBadgeGap : 0;
  const contentWidth = Math.max(labelWidth, detailWidth);

  return Math.max(radialMinNodeWidth, contentWidth + radialNodePaddingX + badgeWidth);
}

function nodeDimensions(node: MindNode, mode: LayoutMode) {
  if (mode === "radial") {
    return { width: radialNodeWidth(node), height: radialNodeHeight };
  }

  return { width: nodeWidth, height: nodeHeight };
}

function layoutTree(root: MindNode, collapsedNodeIds: Set<string>) {
  const visibleTree = filterVisibleTree(root, collapsedNodeIds);
  const rows: Array<MindNode & { depth: number; row: number; parentId?: string }> = [];
  let maxRow = 0;

  const placeNode = (node: MindNode, depth: number, row: number, parentId?: string): number => {
    rows.push({ ...node, depth, row, parentId });
    maxRow = Math.max(maxRow, row);

    let occupiedRow = row;
    (node.children ?? []).forEach((child, index) => {
      const childRow = index === 0 ? row : occupiedRow + 1;
      occupiedRow = placeNode(child, depth + 1, childRow, node.id);
    });

    return occupiedRow;
  };

  placeNode(visibleTree, 0, 0);

  const nodeById = new Map<string, PositionedNode>();
  const nodes: PositionedNode[] = rows.map((node, index) => {
    const positioned = {
      ...node,
      x: 40 + node.depth * treeColumnGap,
      y: 40 + node.row * treeRowGap,
      index,
    };
    nodeById.set(node.id, positioned);
    return positioned;
  });

  const edges: Edge[] = [];
  rows.forEach((node) => {
    if (!node.parentId) {
      return;
    }
    const from = nodeById.get(node.parentId);
    const to = nodeById.get(node.id);
    if (from && to) {
      edges.push({ from, to });
    }
  });

  return { nodes, edges, width: 980, height: Math.max(640, (maxRow + 1) * treeRowGap + 80) };
}

function layoutRadial(root: MindNode, collapsedNodeIds: Set<string>) {
  const visibleTree = filterVisibleTree(root, collapsedNodeIds);
  const nodes: PositionedNode[] = [];
  const edges: Edge[] = [];
  const centerX = 480;
  const centerY = 320;
  let index = 0;

  const placeRadialNode = (node: MindNode, x: number, y: number, depth: number): PositionedNode => {
    const size = nodeDimensions(node, "radial");
    const positioned = { ...node, x: x - size.width / 2, y: y - size.height / 2, depth, index };
    index += 1;
    return positioned;
  };

  const rootNode = placeRadialNode(visibleTree, centerX, centerY, 0);
  nodes.push(rootNode);

  const children = visibleTree.children ?? [];
  children.forEach((child, childIndex) => {
    const angle = (childIndex / children.length) * Math.PI * 2 - Math.PI / 2;
    const branchNode = placeRadialNode(child, centerX + Math.cos(angle) * 210, centerY + Math.sin(angle) * 178, 1);
    nodes.push(branchNode);
    edges.push({ from: rootNode, to: branchNode });

    const grandchildren = child.children ?? [];
    grandchildren.forEach((grandchild, grandIndex) => {
      const siblingSpread = grandchildren.length >= 3 ? 0.5 : 0.42;
      const offset = (grandIndex - (grandchildren.length - 1) / 2) * siblingSpread;
      const leafAngle = angle + offset;
      const leafNode = placeRadialNode(grandchild, centerX + Math.cos(leafAngle) * 370, centerY + Math.sin(leafAngle) * 302, 2);
      nodes.push(leafNode);
      edges.push({ from: branchNode, to: leafNode });
    });
  });

  return { nodes, edges, width: 980, height: 650 };
}

function connectorPath(edge: Edge, mode: LayoutMode) {
  const fromSize = nodeDimensions(edge.from, mode);
  const toSize = nodeDimensions(edge.to, mode);
  const startX = edge.from.x + fromSize.width;
  const startY = edge.from.y + fromSize.height / 2;
  const endX = edge.to.x;
  const endY = edge.to.y + toSize.height / 2;

  if (mode === "tree") {
    const midX = startX + Math.max(18, (endX - startX) * 0.48);
    return `M ${startX} ${startY} H ${midX} V ${endY} H ${endX}`;
  }

  const fromCenterX = edge.from.x + fromSize.width / 2;
  const fromCenterY = edge.from.y + fromSize.height / 2;
  const toCenterX = edge.to.x + toSize.width / 2;
  const toCenterY = edge.to.y + toSize.height / 2;
  const dx = toCenterX - fromCenterX;
  const dy = toCenterY - fromCenterY;
  const distance = Math.hypot(dx, dy) || 1;
  const unitX = dx / distance;
  const unitY = dy / distance;

  const ellipseBoundaryDistance = (radiusX: number, radiusY: number) =>
    1 / Math.hypot(unitX / radiusX, unitY / radiusY);
  const radialStartDistance = ellipseBoundaryDistance(fromSize.width / 2, fromSize.height / 2);
  const radialEndDistance = ellipseBoundaryDistance(toSize.width / 2, toSize.height / 2);
  const radialStartX = fromCenterX + unitX * radialStartDistance;
  const radialStartY = fromCenterY + unitY * radialStartDistance;
  const radialEndX = toCenterX - unitX * radialEndDistance;
  const radialEndY = toCenterY - unitY * radialEndDistance;
  const curveStrength = Math.min(34, Math.max(14, distance * 0.09));
  const bendDirection = edge.to.index % 2 === 0 ? 1 : -1;
  const normalX = -unitY * curveStrength * bendDirection;
  const normalY = unitX * curveStrength * bendDirection;
  const controlDistance = Math.min(86, Math.max(34, distance * 0.32));
  const controlStartX = radialStartX + unitX * controlDistance + normalX;
  const controlStartY = radialStartY + unitY * controlDistance + normalY;
  const controlEndX = radialEndX - unitX * controlDistance + normalX;
  const controlEndY = radialEndY - unitY * controlDistance + normalY;
  return `M ${radialStartX} ${radialStartY} C ${controlStartX} ${controlStartY}, ${controlEndX} ${controlEndY}, ${radialEndX} ${radialEndY}`;
}

function treeConnectorPoints(edge: Edge) {
  const fromSize = nodeDimensions(edge.from, "tree");
  const toSize = nodeDimensions(edge.to, "tree");
  const startX = edge.from.x + fromSize.width;
  const startY = edge.from.y + fromSize.height / 2;
  const endX = edge.to.x;
  const endY = edge.to.y + toSize.height / 2;
  const midX = startX + Math.max(18, (endX - startX) * 0.48);

  return { startX, startY, midX, endX, endY };
}

function normalEdgePaths(edges: Edge[], mode: LayoutMode): NormalEdgePath[] {
  if (mode !== "tree") {
    return edges.map((edge) => ({
      key: `${edge.from.id}-${edge.to.id}`,
      d: connectorPath(edge, mode),
      kind: "radial",
    }));
  }

  const groupedEdges = new Map<string, Edge[]>();
  edges.forEach((edge) => {
    const siblings = groupedEdges.get(edge.from.id) ?? [];
    siblings.push(edge);
    groupedEdges.set(edge.from.id, siblings);
  });

  return Array.from(groupedEdges.entries()).map(([fromId, siblingEdges]) => {
    const sortedEdges = [...siblingEdges].sort((left, right) => left.to.y - right.to.y);

    if (sortedEdges.length === 1) {
      const [edge] = sortedEdges;
      return {
        key: `${edge.from.id}-${edge.to.id}`,
        d: connectorPath(edge, "tree"),
        kind: "single",
      };
    }

    const points = sortedEdges.map(treeConnectorPoints);
    const { startX, startY, midX } = points[0];
    const minY = Math.min(...points.map((point) => point.endY), startY);
    const maxY = Math.max(...points.map((point) => point.endY), startY);
    const branchSegments = points.map((point) => `M ${point.midX} ${point.endY} H ${point.endX}`).join(" ");

    return {
      key: `${fromId}-shared-tree`,
      d: `M ${startX} ${startY} H ${midX} M ${midX} ${minY} V ${maxY} ${branchSegments}`,
      kind: "shared-tree",
    };
  });
}

function addChildNode(root: MindNode, parentId: string, child: MindNode): MindNode {
  if (root.id === parentId) {
    return { ...root, children: [...(root.children ?? []), child] };
  }

  return {
    ...root,
    children: root.children?.map((node) => addChildNode(node, parentId, child)),
  };
}

function deleteNode(root: MindNode, targetId: string): MindNode {
  return {
    ...root,
    children: root.children
      ?.filter((node) => node.id !== targetId)
      .map((node) => deleteNode(node, targetId)),
  };
}

function updateNode(root: MindNode, nodeId: string, updater: (node: MindNode) => MindNode): MindNode {
  if (root.id === nodeId) {
    return updater(root);
  }

  return {
    ...root,
    children: root.children?.map((node) => updateNode(node, nodeId, updater)),
  };
}

function applyTaskStatusToSubtree(node: MindNode, completed: boolean): MindNode {
  return {
    ...node,
    completed,
    children: node.children?.map((child) => applyTaskStatusToSubtree(child, completed)),
  };
}

function normalizeAttachment(attachment: NodeAttachment | StoredAttachment): NodeAttachment {
  const candidate = attachment as StoredAttachment;
  if (candidate.type === "url" || typeof candidate.url === "string") {
    return {
      type: "url",
      url: candidate.url ?? "",
      name: attachment.name,
    };
  }

  return {
    type: candidate.type === "folder" ? "folder" : "file",
    path: candidate.path ?? "",
    name: attachment.name,
  };
}

function attachmentTarget(attachment: NodeAttachment) {
  const normalized = normalizeAttachment(attachment);
  return normalized.type === "url" ? normalized.url : normalized.path;
}

function markdownInline(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\*/g, "\\*").replace(/_/g, "\\_").replace(/`/g, "\\`");
}

function markdownCode(value: string) {
  return value.replace(/`/g, "\\`");
}

function attachmentTypeLabel(attachment: NodeAttachment) {
  const normalized = normalizeAttachment(attachment);
  if (normalized.type === "url") {
    return "URL";
  }
  if (normalized.type === "folder") {
    return "フォルダー";
  }
  return "ファイル";
}

function buildStructuredMarkdown(root: MindNode, title: string) {
  const rows = flattenNodes(root);
  const completedCount = rows.filter((node) => node.completed).length;

  const hierarchyLines = rows.map((node) => {
    const indent = "  ".repeat(node.depth);
    const status = node.completed ? "x" : " ";
    const detail = node.detail ? ` - ${markdownInline(node.detail)}` : "";
    return `${indent}- [${status}] **${markdownInline(node.structuralId)} ${markdownInline(node.label)}**${detail}`;
  });

  const detailLines = rows.flatMap((node) => {
    const attachments = (node.attachments ?? []).map((attachment) => {
      const normalized = normalizeAttachment(attachment);
      return `  - ${attachmentTypeLabel(normalized)}: ${markdownInline(normalized.name)} (${markdownInline(attachmentTarget(normalized))})`;
    });
    return [
      `### ${markdownInline(node.structuralId)} ${markdownInline(node.label)}`,
      "",
      `- ID: \`${markdownCode(node.structuralId)}\``,
      `- 階層: ${node.depth}`,
      `- 状態: ${node.completed ? "完了" : "未完了"}`,
      `- 説明: ${node.detail ? markdownInline(node.detail) : "なし"}`,
      `- 子ノード: ${node.children?.length ?? 0}`,
      "- 紐づき:",
      ...(attachments.length > 0 ? attachments : ["  - なし"]),
      `- 備考: ${node.notes ? markdownInline(node.notes) : "なし"}`,
      "",
    ];
  });

  return [
    `# ${markdownInline(title)}`,
    "",
    "## 概要",
    "",
    `- ルートID: \`${markdownCode(rows[0]?.structuralId ?? "1")}\``,
    `- ノード数: ${rows.length}`,
    `- 完了数: ${completedCount}`,
    "- 生成元: C Mind Map",
    "",
    "## 階層構造",
    "",
    ...hierarchyLines,
    "",
    "## ノード詳細",
    "",
    ...detailLines,
  ].join("\n");
}

export function App() {
  const initialStateRef = useRef<PersistedAppState | null>(null);
  if (!initialStateRef.current) {
    initialStateRef.current = loadPersistedAppState();
  }
  const initialState = initialStateRef.current;
  const [maps, setMaps] = useState<MindMapTab[]>(() => initialState.maps);
  const [archivedMaps, setArchivedMaps] = useState<MindMapTab[]>(() => initialState.archivedMaps);
  const [activeMapId, setActiveMapId] = useState(initialState.activeMapId);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(initialState.layoutMode);
  const [selectedId, setSelectedId] = useState(initialState.selectedId);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<Set<string>>(() => new Set(initialState.collapsedNodeIds));
  const [canvasView, setCanvasView] = useState(initialState.canvasView);
  const [isStateStoreReady, setIsStateStoreReady] = useState(false);
  const [isSharedStateEnabled, setIsSharedStateEnabled] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [canvasViewportSize, setCanvasViewportSize] = useState<CanvasViewportSize | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [fileMenu, setFileMenu] = useState<FileMenuState>(null);
  const [rootTabMenu, setRootTabMenu] = useState<RootTabMenuState>(null);
  const [isRootManagerOpen, setIsRootManagerOpen] = useState(false);
  const [isArchiveManagerOpen, setIsArchiveManagerOpen] = useState(false);
  const [fileStatus, setFileStatus] = useState("File: idle");
  const [dbStatus, setDbStatus] = useState("DB: connecting");
  const [workbenchWidths, setWorkbenchWidths] = useState<WorkbenchWidths>(initialState.workbenchWidths);
  const [workbenchPanelVisibility, setWorkbenchPanelVisibility] = useState<WorkbenchPanelVisibility>(
    initialState.workbenchPanelVisibility,
  );
  const [tableNameColumnWidth, setTableNameColumnWidth] = useState(tableNameColumnDefaultWidth);
  const [detailPanelCollapsed, setDetailPanelCollapsed] = useState<DetailPanelCollapsedState>(
    initialState.detailPanelCollapsed,
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadPersistedTheme());
  const [neonSettings, setNeonSettings] = useState<NeonSettings>(() => loadPersistedNeonSettings());
  const [isNeonSettingsCollapsed, setIsNeonSettingsCollapsed] = useState(true);
  const [neonWaves, setNeonWaves] = useState<NeonWave[]>([]);
  const [neonCompletionPulses, setNeonCompletionPulses] = useState<NeonCompletionPulse[]>([]);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasFrameRef = useRef<HTMLDivElement | null>(null);
  const viewportLayerRef = useRef<SVGGElement | null>(null);
  const stateRevisionRef = useRef(0);
  const applyingRemoteStateRef = useRef(false);
  const saveInFlightRef = useRef(false);
  const pendingSharedStateRef = useRef<PersistedAppState | null>(null);
  const nextNeonWaveIdRef = useRef(1);
  const pendingNeonWaveRef = useRef<{ nodeId: string; kind: NeonWave["kind"] } | null>(null);
  const neonWaveTimeoutsRef = useRef<number[]>([]);
  const nextNeonCompletionPulseIdRef = useRef(1);
  const neonCompletionPulseTimeoutsRef = useRef<number[]>([]);
  const copiedFieldTimeoutRef = useRef<number | null>(null);
  const persistedNodeIds = useMemo(
    () => [...maps, ...archivedMaps].flatMap((mindMap) => collectNodeIds(mindMap.root)),
    [maps, archivedMaps],
  );
  const nextNodeIdRef = useRef(nextNumberFromIds(persistedNodeIds, "custom", 1));
  const nextMapIdRef = useRef(nextNumberFromIds([...maps, ...archivedMaps].map((mindMap) => mindMap.id), "map", 2));
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const resizeRef = useRef<{
    pointerId: number;
    handle: ResizeHandle;
    startX: number;
    origin: WorkbenchWidths;
  } | null>(null);
  const tableColumnResizeRef = useRef<{
    pointerId: number;
    startX: number;
    originWidth: number;
  } | null>(null);

  const activeMap = maps.find((candidate) => candidate.id === activeMapId) ?? maps[0];
  const map = activeMap.root;
  const visibleMap = useMemo(() => filterVisibleTree(map, collapsedNodeIds), [map, collapsedNodeIds]);
  const flatNodes = useMemo(() => flattenNodes(visibleMap), [visibleMap]);
  const allNodes = useMemo(() => flattenNodes(map), [map]);
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();
  const matchingRootIds = useMemo(
    () =>
      new Set(
        normalizedSearchQuery
          ? maps.filter((mindMap) => treeMatchesSearch(mindMap.root, normalizedSearchQuery)).map((mindMap) => mindMap.id)
          : [],
      ),
    [maps, normalizedSearchQuery],
  );
  const matchingNodeIds = useMemo(
    () =>
      new Set(
        normalizedSearchQuery
          ? allNodes.filter((node) => nodeMatchesSearch(node, normalizedSearchQuery)).map((node) => node.id)
          : [],
      ),
    [allNodes, normalizedSearchQuery],
  );
  const layout = useMemo(
    () => (layoutMode === "radial" ? layoutRadial(map, collapsedNodeIds) : layoutTree(map, collapsedNodeIds)),
    [layoutMode, map, collapsedNodeIds],
  );
  const renderedNormalEdgePaths = useMemo(() => normalEdgePaths(layout.edges, layoutMode), [layout.edges, layoutMode]);
  const canvasViewport = {
    width: Math.max(layout.width, Math.ceil(canvasViewportSize?.width ?? 0)),
    height: Math.max(layout.height, Math.ceil(canvasViewportSize?.height ?? 0)),
  };
  const neonSettingsStyle = useMemo<CSSProperties>(() => {
    if (areNeonSettingsDefault(neonSettings)) {
      return {};
    }

    const style: CSSProperties & Record<string, string> = {};
    const setRgbProperty = (name: string, value: string, defaultValue: string) => {
      if (value.toLowerCase() !== defaultValue) {
        style[name] = hexToRgbTriplet(value);
      }
    };
    const setNumberProperty = (name: string, value: number, defaultValue: number) => {
      if (value !== defaultValue) {
        style[name] = String(value);
      }
    };

    setRgbProperty("--neon-node-border-rgb", neonSettings.nodeBorderColor, defaultNeonSettings.nodeBorderColor);
    setRgbProperty(
      "--neon-selected-node-border-rgb",
      neonSettings.selectedNodeBorderColor,
      defaultNeonSettings.selectedNodeBorderColor,
    );
    setRgbProperty("--neon-edge-rgb", neonSettings.edgeColor, defaultNeonSettings.edgeColor);
    setNumberProperty("--neon-edge-brightness", neonSettings.edgeBrightness, defaultNeonSettings.edgeBrightness);
    setNumberProperty("--neon-edge-opacity", neonSettings.edgeOpacity, defaultNeonSettings.edgeOpacity);
    setRgbProperty(
      "--neon-selection-edge-flow-rgb",
      neonSettings.selectionFlowColor,
      defaultNeonSettings.selectionFlowColor,
    );
    setRgbProperty(
      "--neon-selection-edge-glow-rgb",
      neonSettings.selectionGlowColor,
      defaultNeonSettings.selectionGlowColor,
    );
    setNumberProperty(
      "--neon-selection-edge-flow-brightness",
      neonSettings.selectionFlowBrightness,
      defaultNeonSettings.selectionFlowBrightness,
    );
    setNumberProperty(
      "--neon-selection-edge-flow-opacity",
      neonSettings.selectionFlowOpacity,
      defaultNeonSettings.selectionFlowOpacity,
    );
    setRgbProperty(
      "--neon-incomplete-orbit-rgb",
      neonSettings.incompleteOrbitColor,
      defaultNeonSettings.incompleteOrbitColor,
    );
    setNumberProperty(
      "--neon-incomplete-orbit-brightness",
      neonSettings.incompleteOrbitBrightness,
      defaultNeonSettings.incompleteOrbitBrightness,
    );
    setNumberProperty(
      "--neon-incomplete-orbit-opacity",
      neonSettings.incompleteOrbitOpacity,
      defaultNeonSettings.incompleteOrbitOpacity,
    );
    setRgbProperty(
      "--neon-completed-orbit-rgb",
      neonSettings.completedOrbitColor,
      defaultNeonSettings.completedOrbitColor,
    );
    setRgbProperty(
      "--neon-completed-orbit-spark-rgb",
      neonSettings.completedOrbitColor,
      defaultNeonSettings.completedOrbitColor,
    );
    setNumberProperty(
      "--neon-completed-orbit-brightness",
      neonSettings.completedOrbitBrightness,
      defaultNeonSettings.completedOrbitBrightness,
    );
    setNumberProperty(
      "--neon-completed-orbit-opacity",
      neonSettings.completedOrbitOpacity,
      defaultNeonSettings.completedOrbitOpacity,
    );

    return style;
  }, [neonSettings]);
  const contentBounds = useMemo(() => {
    const left = Math.min(...layout.nodes.map((node) => node.x));
    const top = Math.min(...layout.nodes.map((node) => node.y));
    const right = Math.max(...layout.nodes.map((node) => node.x + nodeDimensions(node, layoutMode).width));
    const bottom = Math.max(...layout.nodes.map((node) => node.y + nodeDimensions(node, layoutMode).height));
    return { left, top, right, bottom };
  }, [layout.nodes, layoutMode]);
  const findPositionedNode = (nodeId: string) => layout.nodes.find((node) => node.id === nodeId);
  const clientPointToViewportPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const viewportLayer = viewportLayerRef.current;
    const screenCtm = viewportLayer?.getScreenCTM();
    if (!svg || !screenCtm) {
      return null;
    }

    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(screenCtm.inverse());
  };
  const emitNeonWaveAtPoint = (point: { x: number; y: number } | null, kind: NeonWave["kind"]) => {
    if (themeMode !== "neon" || !point) {
      return;
    }

    const centerX = point.x;
    const centerY = point.y;
    const visibleLeft = -canvasView.x / canvasView.scale;
    const visibleTop = -canvasView.y / canvasView.scale;
    const visibleRight = (canvasViewport.width - canvasView.x) / canvasView.scale;
    const visibleBottom = (canvasViewport.height - canvasView.y) / canvasView.scale;
    const waveLeft = Math.min(0, contentBounds.left, visibleLeft) - 96;
    const waveTop = Math.min(0, contentBounds.top, visibleTop) - 96;
    const waveRight = Math.max(canvasViewport.width, contentBounds.right, visibleRight) + 96;
    const waveBottom = Math.max(canvasViewport.height, contentBounds.bottom, visibleBottom) + 96;
    const rx = Math.max(Math.abs(centerX - waveLeft), Math.abs(waveRight - centerX));
    const ry = Math.max(Math.abs(centerY - waveTop), Math.abs(waveBottom - centerY));
    const gridInsetX = rx * 1.08;
    const gridInsetY = ry * 1.08;
    const waveId = nextNeonWaveIdRef.current;
    nextNeonWaveIdRef.current += 1;
    setNeonWaves((currentWaves) => [
      ...currentWaves,
      {
        id: waveId,
        x: centerX,
        y: centerY,
        rx,
        ry,
        gridX: centerX - gridInsetX,
        gridY: centerY - gridInsetY,
        gridWidth: gridInsetX * 2,
        gridHeight: gridInsetY * 2,
        kind,
      },
    ]);
    const timeoutId = window.setTimeout(() => {
      setNeonWaves((currentWaves) => currentWaves.filter((wave) => wave.id !== waveId));
      neonWaveTimeoutsRef.current = neonWaveTimeoutsRef.current.filter((id) => id !== timeoutId);
    }, 900);
    neonWaveTimeoutsRef.current.push(timeoutId);
  };
  const emitNeonWaveAtNode = (node: PositionedNode | undefined, kind: NeonWave["kind"]) => {
    if (!node) {
      return;
    }

    const size = nodeDimensions(node, layoutMode);
    emitNeonWaveAtPoint(
      {
        x: node.x + size.width / 2,
        y: node.y + size.height / 2,
      },
      kind,
    );
  };
  const emitNeonWave = (nodeId: string, kind: NeonWave["kind"]) => {
    emitNeonWaveAtNode(findPositionedNode(nodeId), kind);
  };
  const emitNeonCompletionPropagation = (nodeId: string, completed: boolean) => {
    if (themeMode !== "neon" || !completed) {
      return;
    }

    const sourceNode = findNode(map, nodeId);
    if (!sourceNode?.children?.length) {
      return;
    }

    const subtreeDepths = collectDescendantDepths(sourceNode);
    const visiblePulses = layout.edges
      .filter((edge) => subtreeDepths.has(edge.from.id) && subtreeDepths.has(edge.to.id))
      .map((edge) => ({
        id: nextNeonCompletionPulseIdRef.current++,
        edgeKey: `${edge.from.id}-${edge.to.id}`,
        path: connectorPath(edge, layoutMode),
        depth: subtreeDepths.get(edge.to.id) ?? 1,
      }));

    if (visiblePulses.length === 0) {
      return;
    }

    setNeonCompletionPulses((currentPulses) => [...currentPulses, ...visiblePulses]);
    const maxDepth = Math.max(...visiblePulses.map((pulse) => pulse.depth));
    const timeoutId = window.setTimeout(
      () => {
        const pulseIds = new Set(visiblePulses.map((pulse) => pulse.id));
        setNeonCompletionPulses((currentPulses) => currentPulses.filter((pulse) => !pulseIds.has(pulse.id)));
        neonCompletionPulseTimeoutsRef.current = neonCompletionPulseTimeoutsRef.current.filter((id) => id !== timeoutId);
      },
      980 + maxDepth * 130,
    );
    neonCompletionPulseTimeoutsRef.current.push(timeoutId);
  };
  const selectedSourceNode = selectedId ? findNode(map, selectedId) : undefined;
  const selectedPathDepths = useMemo(
    () => (selectedSourceNode ? collectDescendantDepths(selectedSourceNode) : new Map<string, number>()),
    [selectedSourceNode],
  );
  const neonSelectionEdges = useMemo<NeonSelectionEdge[]>(() => {
    if (themeMode !== "neon" || !selectedSourceNode?.children?.length) {
      return [];
    }

    return layout.edges
      .filter((edge) => selectedPathDepths.has(edge.from.id) && selectedPathDepths.has(edge.to.id))
      .map((edge) => ({
        edgeKey: `${edge.from.id}-${edge.to.id}`,
        path: connectorPath(edge, layoutMode),
        depth: selectedPathDepths.get(edge.to.id) ?? 1,
      }));
  }, [layout.edges, layoutMode, selectedPathDepths, selectedSourceNode, themeMode]);
  const selectedNode = selectedId ? allNodes.find((node) => node.id === selectedId) : undefined;
  const contextMenuNode = contextMenu ? findNode(map, contextMenu.nodeId) : undefined;
  const rootTabMenuMap = rootTabMenu ? maps.find((candidate) => candidate.id === rootTabMenu.mapId) : undefined;
  const contextMenuChildCount = contextMenuNode?.children?.length ?? 0;
  const contextMenuCollapsed = contextMenu ? collapsedNodeIds.has(contextMenu.nodeId) : false;
  const contextMenuAttachmentCount = contextMenuNode?.attachments?.length ?? 0;
  const childCount = selectedSourceNode?.children?.length ?? 0;
  const completedCount = allNodes.filter((node) => node.completed).length;
  const workbenchGridTemplateColumns = [
    workbenchPanelVisibility.outline ? `${workbenchWidths.outline}px` : "0px",
    workbenchPanelVisibility.canvas ? `minmax(${workbenchWidths.canvas}px, 1fr)` : "0px",
    workbenchPanelVisibility.property ? `${workbenchWidths.property}px` : "0px",
    workbenchPanelVisibility.notes ? `${workbenchWidths.notes}px` : "0px",
  ].join(" ");
  const visibleWorkbenchPanels = workbenchPanelOrder.filter((panelId) => workbenchPanelVisibility[panelId]);
  const workbenchResizeHandles = visibleWorkbenchPanels.slice(0, -1).map((left, index) => ({
    left,
    right: visibleWorkbenchPanels[index + 1],
  }));
  const isNonLightMode = themeMode !== "light";
  const themeToggleTitle = themeToggleLabel(themeMode);

  const copyTextToClipboard = (field: CopyField, text: string) => {
    if (!selectedSourceNode || !navigator.clipboard?.writeText) {
      return;
    }

    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedField(field);
        if (copiedFieldTimeoutRef.current !== null) {
          window.clearTimeout(copiedFieldTimeoutRef.current);
        }
        copiedFieldTimeoutRef.current = window.setTimeout(() => {
          setCopiedField(null);
          copiedFieldTimeoutRef.current = null;
        }, 1200);
      })
      .catch(() => {
        setCopiedField(null);
      });
  };

  const applyPersistedState = (nextState: PersistedAppState) => {
    const normalizedState = normalizePersistedState(nextState);
    applyingRemoteStateRef.current = true;
    setMaps(normalizedState.maps);
    setArchivedMaps(normalizedState.archivedMaps);
    setActiveMapId(normalizedState.activeMapId);
    setLayoutMode(normalizedState.layoutMode);
    setSelectedId(normalizedState.selectedId);
    setCollapsedNodeIds(new Set(normalizedState.collapsedNodeIds));
    setCanvasView(normalizedState.canvasView);
    setWorkbenchWidths(normalizedState.workbenchWidths);
    setWorkbenchPanelVisibility(normalizedState.workbenchPanelVisibility);
    setDetailPanelCollapsed(normalizedState.detailPanelCollapsed);
    window.requestAnimationFrame(() => {
      applyingRemoteStateRef.current = false;
    });
  };

  const buildCurrentState = (): PersistedAppState => ({
    maps,
    archivedMaps,
    activeMapId,
    layoutMode,
    selectedId,
    collapsedNodeIds: Array.from(collapsedNodeIds),
    canvasView,
    workbenchWidths,
    workbenchPanelVisibility,
    detailPanelCollapsed,
  });

  const flushSharedState = () => {
    if (saveInFlightRef.current || !pendingSharedStateRef.current) {
      return;
    }

    const stateToSave = pendingSharedStateRef.current;
    pendingSharedStateRef.current = null;
    saveInFlightRef.current = true;
    saveSharedAppState(stateToSave)
      .then((revision) => {
        stateRevisionRef.current = revision;
        setDbStatus("DB: saved");
      })
      .catch(() => {
        window.localStorage.setItem(storageKey, JSON.stringify(stateToSave));
        setDbStatus("DB: save failed");
      })
      .finally(() => {
        saveInFlightRef.current = false;
        flushSharedState();
      });
  };

  useEffect(() => {
    let canceled = false;

    fetchSharedAppState()
      .then(({ state, revision }) => {
        if (canceled) {
          return;
        }
        stateRevisionRef.current = revision;
        applyPersistedState(state);
        setIsSharedStateEnabled(true);
        setIsStateStoreReady(true);
        setDbStatus("DB: connected");
      })
      .catch(() => {
        if (canceled) {
          return;
        }
        setIsSharedStateEnabled(false);
        setIsStateStoreReady(true);
        setDbStatus("DB: local fallback");
      });

    return () => {
      canceled = true;
    };
  }, []);

  useEffect(() => {
    if (!isSharedStateEnabled) {
      return undefined;
    }

    const events = new EventSource(`${stateServerUrl}/events`);
    events.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        const revision = Number(payload.revision) || 0;
        if (saveInFlightRef.current || pendingSharedStateRef.current) {
          return;
        }
        if (!payload.state || revision <= stateRevisionRef.current) {
          return;
        }
        stateRevisionRef.current = revision;
        applyPersistedState(payload.state);
        setDbStatus("DB: synced");
      } catch {
        setDbStatus("DB: sync failed");
      }
    };
    events.onerror = () => {
      setDbStatus("DB: reconnecting");
    };

    return () => events.close();
  }, [isSharedStateEnabled]);

  useEffect(() => {
    if (!isStateStoreReady || applyingRemoteStateRef.current) {
      return;
    }

    const stateToSave = buildCurrentState();
    if (!isSharedStateEnabled) {
      window.localStorage.setItem(storageKey, JSON.stringify(stateToSave));
      return;
    }

    pendingSharedStateRef.current = stateToSave;
    flushSharedState();
  }, [
    maps,
    archivedMaps,
    activeMapId,
    layoutMode,
    selectedId,
    collapsedNodeIds,
    canvasView,
    workbenchWidths,
    workbenchPanelVisibility,
    detailPanelCollapsed,
    isStateStoreReady,
    isSharedStateEnabled,
  ]);

  useEffect(() => {
    window.localStorage.setItem(themeStorageKey, themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (areNeonSettingsDefault(neonSettings)) {
      window.localStorage.removeItem(neonSettingsStorageKey);
      return;
    }

    window.localStorage.setItem(neonSettingsStorageKey, JSON.stringify(neonSettings));
  }, [neonSettings]);

  useEffect(() => {
    const canvasFrame = canvasFrameRef.current;
    if (!canvasFrame) {
      return undefined;
    }

    const updateCanvasViewportSize = () => {
      const rect = canvasFrame.getBoundingClientRect();
      setCanvasViewportSize((currentSize) => {
        const nextSize = {
          width: Math.ceil(rect.width),
          height: Math.ceil(rect.height),
        };

        if (currentSize?.width === nextSize.width && currentSize.height === nextSize.height) {
          return currentSize;
        }

        return nextSize;
      });
    };

    updateCanvasViewportSize();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateCanvasViewportSize);
      return () => window.removeEventListener("resize", updateCanvasViewportSize);
    }

    const resizeObserver = new ResizeObserver(updateCanvasViewportSize);
    resizeObserver.observe(canvasFrame);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    const pendingWave = pendingNeonWaveRef.current;
    if (!pendingWave) {
      return;
    }

    pendingNeonWaveRef.current = null;
    const positionedNode = findPositionedNode(pendingWave.nodeId);
    if (!positionedNode) {
      return;
    }

    emitNeonWaveAtNode(positionedNode, pendingWave.kind);
  }, [layout.nodes, layoutMode, themeMode]);

  useEffect(
    () => () => {
      neonWaveTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
      neonWaveTimeoutsRef.current = [];
      neonCompletionPulseTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
      neonCompletionPulseTimeoutsRef.current = [];
      if (copiedFieldTimeoutRef.current !== null) {
        window.clearTimeout(copiedFieldTimeoutRef.current);
        copiedFieldTimeoutRef.current = null;
      }
    },
    [],
  );

  const clampCanvasView = (view: CanvasView): CanvasView => {
    const minVisible = 96;
    const scaledLeft = contentBounds.left * view.scale + view.x;
    const scaledRight = contentBounds.right * view.scale + view.x;
    const scaledTop = contentBounds.top * view.scale + view.y;
    const scaledBottom = contentBounds.bottom * view.scale + view.y;
    let nextX = view.x;
    let nextY = view.y;

    if (scaledRight < minVisible) {
      nextX += minVisible - scaledRight;
    } else if (scaledLeft > canvasViewport.width - minVisible) {
      nextX -= scaledLeft - (canvasViewport.width - minVisible);
    }

    if (scaledBottom < minVisible) {
      nextY += minVisible - scaledBottom;
    } else if (scaledTop > canvasViewport.height - minVisible) {
      nextY -= scaledTop - (canvasViewport.height - minVisible);
    }

    return { ...view, x: nextX, y: nextY };
  };

  const startCanvasPan = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 2) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: canvasView.x,
      originY: canvasView.y,
    };
    setIsPanning(true);
  };

  const moveCanvasPan = (event: PointerEvent<SVGSVGElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    setCanvasView((currentView) => ({
      ...clampCanvasView({
        ...currentView,
        x: pan.originX + event.clientX - pan.startX,
        y: pan.originY + event.clientY - pan.startY,
      }),
    }));
  };

  const stopCanvasPan = (event: PointerEvent<SVGSVGElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) {
      return;
    }
    event.currentTarget.releasePointerCapture(event.pointerId);
    panRef.current = null;
    setIsPanning(false);
  };

  const zoomCanvas = (event: WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const svg = svgRef.current;
    if (!svg) {
      return;
    }

    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const screenCtm = svg.getScreenCTM();
    if (!screenCtm) {
      return;
    }

    const pointer = point.matrixTransform(screenCtm.inverse());
    const zoomDirection = Math.sign(event.deltaY);
    if (zoomDirection === 0) {
      return;
    }

    setCanvasView((currentView) => {
      const nextScale = Math.min(2.4, Math.max(0.4, currentView.scale - zoomDirection * canvasZoomStep));
      const ratio = nextScale / currentView.scale;
      return clampCanvasView({
        x: pointer.x - (pointer.x - currentView.x) * ratio,
        y: pointer.y - (pointer.y - currentView.y) * ratio,
        scale: nextScale,
      });
    });
  };

  const resetCanvasView = () => {
    setCanvasView({ x: 0, y: 0, scale: 1 });
  };

  const resetWorkbenchWidths = () => {
    setWorkbenchWidths(defaultAppState().workbenchWidths);
  };

  const toggleWorkbenchPanel = (panelId: WorkbenchPanelId) => {
    setWorkbenchPanelVisibility((currentVisibility) => ({
      ...currentVisibility,
      [panelId]: !currentVisibility[panelId],
    }));
  };

  const resizeAdjacentColumns = (widths: WorkbenchWidths, handle: ResizeHandle, deltaX: number): WorkbenchWidths => {
    const next = { ...widths };
    const applyDelta = (leftKey: keyof WorkbenchWidths, rightKey: keyof WorkbenchWidths) => {
      const originLeft = widths[leftKey];
      const originRight = widths[rightKey];

      if (deltaX >= 0) {
        const rightShrink = Math.min(deltaX, originRight - minWorkbenchWidths[rightKey]);
        next[leftKey] = originLeft + deltaX;
        next[rightKey] = originRight - rightShrink;
        return;
      }

      const leftShrink = Math.min(-deltaX, originLeft - minWorkbenchWidths[leftKey]);
      next[leftKey] = originLeft - leftShrink;
      next[rightKey] = originRight - deltaX;
    };

    applyDelta(handle.left, handle.right);
    return next;
  };

  const startWorkbenchResize = (handle: ResizeHandle, event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      origin: workbenchWidths,
    };
  };

  const moveWorkbenchResize = (event: PointerEvent<HTMLDivElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    const deltaX = event.clientX - resize.startX;
    setWorkbenchWidths(resizeAdjacentColumns(resize.origin, resize.handle, deltaX));
  };

  const stopWorkbenchResize = (event: PointerEvent<HTMLDivElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }

    event.currentTarget.releasePointerCapture(event.pointerId);
    resizeRef.current = null;
  };

  const startTableColumnResize = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    tableColumnResizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      originWidth: tableNameColumnWidth,
    };
  };

  const moveTableColumnResize = (event: PointerEvent<HTMLDivElement>) => {
    const resize = tableColumnResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    const deltaX = event.clientX - resize.startX;
    setTableNameColumnWidth(
      Math.min(tableNameColumnMaxWidth, Math.max(tableNameColumnMinWidth, resize.originWidth + deltaX)),
    );
  };

  const stopTableColumnResize = (event: PointerEvent<HTMLDivElement>) => {
    const resize = tableColumnResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }

    event.currentTarget.releasePointerCapture(event.pointerId);
    tableColumnResizeRef.current = null;
  };

  const toggleDetailPanel = (panelId: DetailPanelId) => {
    setDetailPanelCollapsed((currentState) => ({
      ...currentState,
      [panelId]: !currentState[panelId],
    }));
  };

  const updateActiveMap = (updater: (root: MindNode) => MindNode) => {
    setMaps((currentMaps) =>
      currentMaps.map((candidate) => {
        if (candidate.id !== activeMapId) {
          return candidate;
        }
        const nextRoot = updater(candidate.root);
        return { ...candidate, title: nextRoot.label, root: nextRoot };
      }),
    );
  };

  const switchRootTab = (mapId: string) => {
    const nextMap = maps.find((candidate) => candidate.id === mapId);
    if (!nextMap) {
      return;
    }

    setActiveMapId(mapId);
    setSelectedId(nextMap.root.id);
    setCollapsedNodeIds(new Set());
    resetCanvasView();
    closeAllMenus();
  };

  const createRootTab = () => {
    const nextMapNumber = nextMapIdRef.current;
    nextMapIdRef.current += 1;
    const root: MindNode = {
      id: `root-${nextMapNumber}`,
      label: `新しい構想 ${nextMapNumber}`,
      detail: "中心テーマ",
    };
    const nextMap: MindMapTab = {
      id: `map-${nextMapNumber}`,
      title: root.label,
      root,
    };

    setMaps((currentMaps) => [...currentMaps, nextMap]);
    setActiveMapId(nextMap.id);
    setSelectedId(root.id);
    pendingNeonWaveRef.current = { nodeId: root.id, kind: "add" };
    setCollapsedNodeIds(new Set());
    resetCanvasView();
    closeAllMenus();
  };

  const openRootTabMenu = (mapId: string, event: MouseEvent<Element>) => {
    event.preventDefault();
    event.stopPropagation();
    setActiveMapId(mapId);
    setRootTabMenu({ mapId, x: event.clientX, y: event.clientY });
    closeNodeMenu();
    closeFileMenu();
  };

  const openNodeMenu = (nodeId: string, event: MouseEvent<Element>) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(nodeId);
    setContextMenu({ nodeId, x: event.clientX, y: event.clientY });
  };

  const closeNodeMenu = () => {
    setContextMenu(null);
  };

  const closeFileMenu = () => {
    setFileMenu(null);
  };

  const closeRootTabMenu = () => {
    setRootTabMenu(null);
  };

  const closeAllMenus = () => {
    closeNodeMenu();
    closeFileMenu();
    closeRootTabMenu();
  };

  const openRootManager = () => {
    closeAllMenus();
    setIsRootManagerOpen(true);
  };

  const openArchiveManager = () => {
    closeAllMenus();
    setIsArchiveManagerOpen(true);
  };

  const renameRootTab = (mapId: string) => {
    const targetMap = maps.find((candidate) => candidate.id === mapId);
    if (!targetMap) {
      closeRootTabMenu();
      return;
    }

    const nextTitle = window.prompt("ルートタブ名", targetMap.title)?.trim();
    if (!nextTitle) {
      closeRootTabMenu();
      return;
    }

    setMaps((currentMaps) =>
      currentMaps.map((candidate) =>
        candidate.id === mapId
          ? {
              ...candidate,
              title: nextTitle,
              root: {
                ...candidate.root,
                label: nextTitle,
              },
            }
          : candidate,
      ),
    );
    setSelectedId((currentId) => (targetMap.root.id === currentId ? targetMap.root.id : currentId));
    closeRootTabMenu();
  };

  const closeRootTab = (mapId: string, event?: MouseEvent<Element>) => {
    event?.preventDefault();
    event?.stopPropagation();

    if (maps.length <= 1) {
      closeRootTabMenu();
      return;
    }

    const closingIndex = maps.findIndex((candidate) => candidate.id === mapId);
    if (closingIndex < 0) {
      closeRootTabMenu();
      return;
    }

    const archivedMap = maps[closingIndex];
    const remainingMaps = maps.filter((candidate) => candidate.id !== mapId);
    const fallbackMap = remainingMaps[Math.min(closingIndex, remainingMaps.length - 1)];
    setMaps(remainingMaps);
    setArchivedMaps((currentMaps) => [archivedMap, ...currentMaps.filter((candidate) => candidate.id !== mapId)]);

    if (activeMapId === mapId) {
      setActiveMapId(fallbackMap.id);
      setSelectedId(fallbackMap.root.id);
      setCollapsedNodeIds(new Set());
      resetCanvasView();
    }

    closeAllMenus();
  };

  const restoreArchivedRoot = (mapId: string) => {
    const targetMap = archivedMaps.find((candidate) => candidate.id === mapId);
    if (!targetMap) {
      return;
    }

    setArchivedMaps((currentMaps) => currentMaps.filter((candidate) => candidate.id !== mapId));
    setMaps((currentMaps) => [...currentMaps, targetMap]);
    setActiveMapId(targetMap.id);
    setSelectedId(targetMap.root.id);
    setCollapsedNodeIds(new Set());
    resetCanvasView();
    setIsArchiveManagerOpen(false);
  };

  const deleteArchivedRoot = (mapId: string) => {
    const targetMap = archivedMaps.find((candidate) => candidate.id === mapId);
    if (!targetMap) {
      return;
    }

    if (!window.confirm(`${targetMap.title} を完全に削除しますか？`)) {
      return;
    }

    setArchivedMaps((currentMaps) => currentMaps.filter((candidate) => candidate.id !== mapId));
  };

  const clearSelectionFromCanvas = (event: MouseEvent<Element>) => {
    const target = event.target;
    const clickedBackground =
      event.target === event.currentTarget ||
      (target instanceof SVGElement && target.classList.contains("canvas-grid"));
    if (event.button !== 0 || !clickedBackground) {
      return;
    }
    setSelectedId("");
    closeAllMenus();
  };

  const createChildNode = (parentId: string) => {
    const nextNodeNumber = nextNodeIdRef.current;
    nextNodeIdRef.current += 1;
    const child: MindNode = {
      id: `custom-${nextNodeNumber}`,
      label: `新規ノード ${nextNodeNumber}`,
      detail: "追加したノード",
    };

    updateActiveMap((currentMap) => addChildNode(currentMap, parentId, child));
    pendingNeonWaveRef.current = { nodeId: child.id, kind: "add" };
    setCollapsedNodeIds((currentIds) => {
      const nextIds = new Set(currentIds);
      nextIds.delete(parentId);
      return nextIds;
    });
    setSelectedId(child.id);
    closeNodeMenu();
  };

  const removeNode = (nodeId: string) => {
    if (nodeId === map.id) {
      return;
    }

    emitNeonWave(nodeId, "remove");
    updateActiveMap((currentMap) => deleteNode(currentMap, nodeId));
    setCollapsedNodeIds((currentIds) => {
      const targetNode = findNode(map, nodeId);
      const nextIds = new Set(currentIds);
      nextIds.delete(nodeId);
      if (targetNode) {
        collectDescendantIds(targetNode).forEach((id) => nextIds.delete(id));
      }
      return nextIds;
    });
    setSelectedId(map.id);
    closeNodeMenu();
  };

  const attachLocalFiles = async (nodeId: string) => {
    if (!window.cMindMap) {
      setFileStatus("File: desktop app required");
      closeNodeMenu();
      closeFileMenu();
      return;
    }

    const files = await window.cMindMap.chooseFile();
    if (files.length === 0) {
      setFileStatus("File: canceled");
      closeNodeMenu();
      closeFileMenu();
      return;
    }

    const fileAttachments: FileAttachment[] = files.map((file) => ({
      ...file,
      type: "file",
    }));

    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => ({
        ...node,
        attachments: [...(node.attachments ?? []), ...fileAttachments],
      })),
    );
    setSelectedId(nodeId);
    setFileStatus(files.length === 1 ? `File: linked ${files[0].name}` : `File: linked ${files.length} files`);
    closeNodeMenu();
    closeFileMenu();
  };

  const attachLocalFolders = async (nodeId: string) => {
    if (!window.cMindMap) {
      setFileStatus("Folder: desktop app required");
      closeNodeMenu();
      closeFileMenu();
      return;
    }

    const folders = await window.cMindMap.chooseFolder();
    if (folders.length === 0) {
      setFileStatus("Folder: canceled");
      closeNodeMenu();
      closeFileMenu();
      return;
    }

    const folderAttachments: FolderAttachment[] = folders.map((folder) => ({
      ...folder,
      type: "folder",
    }));

    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => ({
        ...node,
        attachments: [...(node.attachments ?? []), ...folderAttachments],
      })),
    );
    setSelectedId(nodeId);
    setFileStatus(
      folders.length === 1 ? `Folder: linked ${folders[0].name}` : `Folder: linked ${folders.length} folders`,
    );
    closeNodeMenu();
    closeFileMenu();
  };

  const attachUrl = (nodeId: string) => {
    const rawUrl = window.prompt("紐づけるURL", "https://")?.trim();
    if (!rawUrl) {
      closeNodeMenu();
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      setFileStatus("Link: invalid URL");
      closeNodeMenu();
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      setFileStatus("Link: http/https URL required");
      closeNodeMenu();
      return;
    }

    const attachment: UrlAttachment = {
      type: "url",
      url: parsedUrl.href,
      name: parsedUrl.hostname || parsedUrl.href,
    };

    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => ({
        ...node,
        attachments: [...(node.attachments ?? []), attachment],
      })),
    );
    setSelectedId(nodeId);
    setFileStatus(`Link: linked ${attachment.name}`);
    closeNodeMenu();
    closeFileMenu();
  };

  const exportStructuredMarkdown = async () => {
    if (!window.cMindMap?.exportMarkdown) {
      setFileStatus("Markdown: desktop app required");
      return;
    }

    const title = activeMap.title || map.label;
    const content = buildStructuredMarkdown(map, title);
    const result = await window.cMindMap.exportMarkdown(`${title}-構造化テキスト.md`, content);
    if (result.ok) {
      setFileStatus(`Markdown: exported ${result.name ?? "構造化テキスト.md"}`);
    } else if (result.canceled) {
      setFileStatus("Markdown: canceled");
    } else {
      setFileStatus(`Markdown: ${result.error ?? "export failed"}`);
    }
  };

  const openAttachedFile = async (file: NodeAttachment) => {
    if (!window.cMindMap) {
      setFileStatus("File: desktop app required");
      closeNodeMenu();
      closeFileMenu();
      return;
    }

    const attachment = normalizeAttachment(file);
    const result = attachment.type === "url" ? await window.cMindMap.openUrl(attachment.url) : await window.cMindMap.openFile(attachment.path);
    setFileStatus(
      result.ok
        ? `${attachment.type === "url" ? "Link" : attachment.type === "folder" ? "Folder" : "File"}: opened ${attachment.name}`
        : `${attachment.type === "url" ? "Link" : attachment.type === "folder" ? "Folder" : "File"}: ${result.error ?? "open failed"}`,
    );
    closeNodeMenu();
    closeFileMenu();
  };

  const openFirstAttachedFile = async (nodeId: string) => {
    const node = findNode(map, nodeId);
    const file = node?.attachments?.[0];
    if (!file) {
      setFileStatus("File: no attachment");
      closeNodeMenu();
      return;
    }

    await openAttachedFile(file);
  };

  const showAttachedFileInFolder = async (file: NodeAttachment) => {
    const attachment = normalizeAttachment(file);
    if (attachment.type !== "file") {
      await openAttachedFile(attachment);
      return;
    }

    if (!window.cMindMap) {
      setFileStatus("File: desktop app required");
      closeFileMenu();
      return;
    }

    const result = await window.cMindMap.showInFolder(attachment.path);
    setFileStatus(result.ok ? `File: folder ${attachment.name}` : `File: ${result.error ?? "folder open failed"}`);
    closeFileMenu();
  };

  const openFileMenu = (nodeId: string, file: NodeAttachment, event: MouseEvent<Element>) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(nodeId);
    closeNodeMenu();
    setFileMenu({ nodeId, file, x: event.clientX, y: event.clientY });
  };

  const updateNodeNotes = (nodeId: string, notes: string) => {
    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => ({
        ...node,
        notes,
      })),
    );
  };

  const updateNodeLabel = (nodeId: string, label: string) => {
    const nextLabel = clampText(label, maxNodeLabelLength);
    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => ({
        ...node,
        label: nextLabel,
      })),
    );
  };

  const updateNodeDetail = (nodeId: string, detail: string) => {
    const nextDetail = clampText(detail, maxNodeDetailLength);
    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => ({
        ...node,
        detail: nextDetail,
      })),
    );
  };

  const updateNodeCompleted = (nodeId: string, completed: boolean) => {
    emitNeonWave(nodeId, "complete");
    emitNeonCompletionPropagation(nodeId, completed);
    updateActiveMap((currentMap) =>
      updateNode(currentMap, nodeId, (node) => applyTaskStatusToSubtree(node, completed)),
    );
  };

  const toggleNodeCompleted = (nodeId: string, event: MouseEvent<Element>) => {
    event.preventDefault();
    event.stopPropagation();

    const sourceNode = findNode(map, nodeId);
    if (!sourceNode) {
      return;
    }

    const nextCompleted = !sourceNode.completed;
    updateNodeCompleted(nodeId, nextCompleted);
    setSelectedId(nodeId);
    closeNodeMenu();
    closeFileMenu();
  };

  const toggleCollapsed = (nodeId: string) => {
    const node = findNode(map, nodeId);
    if (!node?.children?.length) {
      return;
    }

    emitNeonWave(nodeId, "toggle");
    setCollapsedNodeIds((currentIds) => {
      const nextIds = new Set(currentIds);
      if (nextIds.has(nodeId)) {
        nextIds.delete(nodeId);
      } else {
        nextIds.add(nodeId);
      }
      return nextIds;
    });
    closeNodeMenu();
  };

  const selectNodeFromMap = (nodeId: string, event: MouseEvent<Element>) => {
    emitNeonWaveAtPoint(clientPointToViewportPoint(event.clientX, event.clientY), "click");
    setSelectedId(nodeId);
  };

  const createChildNodeFromMapButton = (parentId: string, event: MouseEvent<Element> | KeyboardEvent<Element>) => {
    event.preventDefault();
    event.stopPropagation();
    createChildNode(parentId);
    closeFileMenu();
  };

  const handleAddChildKeyDown = (parentId: string, event: KeyboardEvent<Element>) => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    createChildNodeFromMapButton(parentId, event);
  };

  const selectChildNodeFromList = (childId: string) => {
    if (selectedSourceNode) {
      setCollapsedNodeIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.delete(selectedSourceNode.id);
        return nextIds;
      });
    }
    setSelectedId(childId);
  };

  const updateNeonSetting = (key: NeonColorSettingKey, value: string) => {
    if (!isHexColor(value)) {
      return;
    }
    setNeonSettings((currentSettings) => ({ ...currentSettings, [key]: value.toLowerCase() }));
  };
  const updateNeonNumberSetting = (key: NeonNumberSettingKey, value: string, min: number, max: number) => {
    setNeonSettings((currentSettings) => ({
      ...currentSettings,
      [key]: normalizeRangeValue(value, currentSettings[key], min, max),
    }));
  };
  const formatNeonPercent = (value: number) => `${Math.round(value * 100)}%`;
  const formatNeonSpeed = (value: number) => `${value.toFixed(1)}x`;
  const renderNeonColorSetting = (label: string, key: NeonColorSettingKey, testId: string) => (
    <div className="neon-color-setting-row">
      <label className="neon-color-picker-label">
        <span>色</span>
        <input
          type="color"
          data-testid={testId}
          value={neonSettings[key]}
          onChange={(event) => updateNeonSetting(key, event.target.value)}
        />
      </label>
      <div className="neon-color-presets" aria-label={`${label}のプリセット色`}>
        {neonColorPresets.map((preset) => {
          const isActive = neonSettings[key] === preset.color;

          return (
            <button
              key={preset.color}
              type="button"
              className={`neon-color-preset ${isActive ? "active" : ""}`}
              data-testid={`neon-color-preset-${key}-${preset.color.slice(1)}`}
              title={`${label}を${preset.name}に変更`}
              aria-label={`${label}を${preset.name}に変更`}
              aria-pressed={isActive}
              style={{ backgroundColor: preset.color }}
              onClick={() => updateNeonSetting(key, preset.color)}
            />
          );
        })}
      </div>
    </div>
  );

  return (
    <main
      className={`app-shell theme-${themeMode}`}
      data-theme={themeMode}
      style={neonSettingsStyle}
      onClick={() => {
        closeAllMenus();
      }}
    >
      <header className="menu-bar">
        <div className="app-title">
          <FolderTree size={17} />
          <strong>C Mind Map</strong>
          <span>sample-map.cmm</span>
        </div>
        <nav className="menu-items" aria-label="メニュー">
          <button>ファイル</button>
          <button>編集</button>
          <button>表示</button>
          <button>ノード</button>
          <button>出力</button>
          <button data-testid="open-root-manager-menu" onClick={openRootManager}>ルート管理</button>
          <button data-testid="open-archive-manager-menu" onClick={openArchiveManager}>アーカイブ</button>
        </nav>
      </header>

      <div className="tool-bar" data-testid="tool-bar">
        <button title="保存">
          <Save size={16} />
        </button>
        <button data-testid="export-markdown" title="Markdown出力" onClick={exportStructuredMarkdown}>
          <FileText size={16} />
          <span>Markdown</span>
        </button>
        <button title="子ノード追加" disabled={!selectedSourceNode} onClick={() => selectedSourceNode && createChildNode(selectedSourceNode.id)}>
          <Plus size={16} />
        </button>
        <button title="名前変更">
          <SquarePen size={16} />
        </button>
        <span className="separator" />
        <button
          data-testid="layout-tree"
          className={layoutMode === "tree" ? "pressed" : ""}
          onClick={() => setLayoutMode("tree")}
          title="右下ツリー"
        >
          <ListTree size={16} />
          <span>右下ツリー</span>
        </button>
        <button
          data-testid="layout-radial"
          className={layoutMode === "radial" ? "pressed" : ""}
          onClick={() => setLayoutMode("radial")}
          title="放射状"
        >
          <Orbit size={16} />
          <span>放射状</span>
        </button>
        <button
          data-testid="layout-table"
          className={layoutMode === "table" ? "pressed" : ""}
          onClick={() => setLayoutMode("table")}
          title="階層表示"
        >
          <AlignLeft size={16} />
          <span>階層表示</span>
        </button>
        <span className="separator" />
        <button data-testid="reset-view" title="再配置" onClick={resetCanvasView}>
          <RefreshCcw size={16} />
        </button>
        <button data-testid="reset-panel-widths" title="パネル幅をリセット" onClick={resetWorkbenchWidths}>
          <Maximize2 size={16} />
        </button>
        <span className="separator" />
        <div className="panel-visibility-controls" aria-label="パネル表示切り替え">
          <button
            type="button"
            data-testid="toggle-outline-pane"
            className={workbenchPanelVisibility.outline ? "pressed" : ""}
            aria-pressed={workbenchPanelVisibility.outline}
            title={workbenchPanelVisibility.outline ? "アウトラインを非表示" : "アウトラインを表示"}
            onClick={() => toggleWorkbenchPanel("outline")}
          >
            <ListTree size={15} />
            <span>アウトライン</span>
          </button>
          <button
            type="button"
            data-testid="toggle-canvas-pane"
            className={workbenchPanelVisibility.canvas ? "pressed" : ""}
            aria-pressed={workbenchPanelVisibility.canvas}
            title={workbenchPanelVisibility.canvas ? "キャンバスを非表示" : "キャンバスを表示"}
            onClick={() => toggleWorkbenchPanel("canvas")}
          >
            <Orbit size={15} />
            <span>キャンバス</span>
          </button>
          <button
            type="button"
            data-testid="toggle-notes-pane"
            className={workbenchPanelVisibility.notes ? "pressed" : ""}
            aria-pressed={workbenchPanelVisibility.notes}
            title={workbenchPanelVisibility.notes ? "追加情報・備考を非表示" : "追加情報・備考を表示"}
            onClick={() => toggleWorkbenchPanel("notes")}
          >
            <FileText size={15} />
            <span>備考</span>
          </button>
          <button
            type="button"
            data-testid="toggle-property-pane"
            className={workbenchPanelVisibility.property ? "pressed" : ""}
            aria-pressed={workbenchPanelVisibility.property}
            title={workbenchPanelVisibility.property ? "プロパティを非表示" : "プロパティを表示"}
            onClick={() => toggleWorkbenchPanel("property")}
          >
            <SquarePen size={15} />
            <span>プロパティ</span>
          </button>
        </div>
        <button
          data-testid="toggle-theme"
          className={isNonLightMode ? "pressed" : ""}
          title={themeToggleTitle}
          aria-label={themeToggleTitle}
          aria-pressed={isNonLightMode}
          onClick={() => setThemeMode(nextThemeMode)}
        >
          {themeMode === "light" ? <Moon size={16} /> : themeMode === "dark" ? <Sparkles size={16} /> : <Sun size={16} />}
          <span>{themeMode === "light" ? "ダーク" : themeMode === "dark" ? "ネオン" : "ライト"}</span>
        </button>
        <div className="search-box">
          <Search size={15} />
          <input
            aria-label="検索"
            placeholder="ノード検索"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          <button
            type="button"
            data-testid="clear-search"
            title="検索をクリア"
            disabled={!searchQuery}
            onClick={() => setSearchQuery("")}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="root-tabs" data-testid="root-tabs">
        {maps.map((mindMap) => (
          <button
            key={mindMap.id}
            data-testid="root-tab"
            data-map-id={mindMap.id}
            className={`${mindMap.id === activeMapId ? "active" : ""} ${matchingRootIds.has(mindMap.id) ? "search-hit" : ""}`}
            onClick={() => switchRootTab(mindMap.id)}
            onContextMenu={(event) => openRootTabMenu(mindMap.id, event)}
            title={mindMap.title}
          >
            <FolderKanban size={14} />
            <span>{mindMap.title}</span>
            <span
              role="button"
              aria-label={`${mindMap.title} を閉じる`}
              className="tab-close"
              data-testid="root-tab-close"
              onClick={(event) => closeRootTab(mindMap.id, event)}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <X size={12} />
            </span>
          </button>
        ))}
        <button data-testid="add-root-tab" className="add-tab" onClick={createRootTab} title="ルートを追加">
          <Plus size={14} />
        </button>
        <button data-testid="open-root-manager" className="manage-roots" onClick={openRootManager} title="ルートノード管理">
          <FolderTree size={14} />
          <span>管理</span>
        </button>
        <button data-testid="open-archive-manager" className="manage-roots" onClick={openArchiveManager} title="アーカイブ管理">
          <Archive size={14} />
          <span>アーカイブ</span>
        </button>
      </div>

      <section className="workbench" style={{ gridTemplateColumns: workbenchGridTemplateColumns }}>
        {workbenchPanelVisibility.outline && (
          <aside className="left-pane" data-testid="outline-pane">
            <div className="pane-title">
              <span>アウトライン</span>
              <small>{flatNodes.length} nodes</small>
            </div>
            <div className="tree-grid" role="tree">
              {flatNodes.map((node) => (
                <button
                  key={node.id}
                  data-outline-node-id={node.id}
                  className={`${selectedId === node.id ? "selected" : ""} ${matchingNodeIds.has(node.id) ? "search-hit" : ""}`}
                  onClick={() => setSelectedId(node.id)}
                  onContextMenu={(event) => openNodeMenu(node.id, event)}
                  style={{ paddingLeft: 6 + node.depth * 14 }}
                >
                  <CircleDot size={8} />
                  <small>{node.structuralId}</small>
                  <span>{node.label}</span>
                </button>
              ))}
            </div>
          </aside>
        )}
        {workbenchPanelVisibility.canvas && (
        <section className="center-pane">
          <div className="canvas-header">
            <div>
              <strong>{layoutMode === "tree" ? "右下ツリー表示" : layoutMode === "radial" ? "放射状表示" : "ツリー一覧"}</strong>
              <span>選択: {selectedSourceNode?.label ?? "なし"}</span>
            </div>
            <div className="status-chips">
              <span>Depth {selectedNode?.depth ?? "-"}</span>
              <span>Children {childCount}</span>
            </div>
          </div>
          <div ref={canvasFrameRef} className="canvas-frame" data-testid="canvas-frame">
            {layoutMode === "table" ? (
              <div
                className="table-view"
                data-testid="table-view"
                onClick={clearSelectionFromCanvas}
                style={{ "--table-name-column-width": `${tableNameColumnWidth}px` } as CSSProperties}
              >
                <table>
                  <colgroup>
                    <col className="table-name-column" />
                    <col className="table-detail-column" />
                    <col className="table-count-column" />
                    <col className="table-attachment-column" />
                    <col className="table-id-column" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="table-name-header">
                        <span>名称</span>
                        <div
                          className="table-column-resize-handle"
                          data-testid="table-name-column-resize"
                          role="separator"
                          aria-label="名称列の幅を調整"
                          aria-orientation="vertical"
                          aria-valuemin={tableNameColumnMinWidth}
                          aria-valuemax={tableNameColumnMaxWidth}
                          aria-valuenow={tableNameColumnWidth}
                          onClick={(event) => event.stopPropagation()}
                          onPointerDown={startTableColumnResize}
                          onPointerMove={moveTableColumnResize}
                          onPointerUp={stopTableColumnResize}
                          onPointerCancel={stopTableColumnResize}
                        />
                      </th>
                      <th>説明</th>
                      <th>子</th>
                      <th>紐づき</th>
                      <th>ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allNodes.map((node) => (
                      <tr
                        key={node.id}
                        data-testid="table-node-row"
                        data-node-id={node.id}
                        className={`${selectedId === node.id ? "selected" : ""} ${node.completed ? "completed" : ""} ${matchingNodeIds.has(node.id) ? "search-hit" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedId(node.id);
                        }}
                        onContextMenu={(event) => openNodeMenu(node.id, event)}
                      >
                        <td className="tree-name-cell tree-column-cell">
                          <div
                            className={`tree-node-content ${node.depth > 0 ? "has-parent" : ""}`}
                            data-testid="table-node-name"
                            data-node-depth={node.depth}
                            data-tree-guides={node.treeGuideContinuations.map((continues) => (continues ? "1" : "0")).join("")}
                            style={{ "--tree-depth": node.depth } as CSSProperties}
                          >
                            {node.treeGuideContinuations.map((continues, index) => {
                              const isBranchGuide = index === node.treeGuideContinuations.length - 1;
                              if (!continues && !isBranchGuide) {
                                return null;
                              }

                              return (
                                <span
                                  key={index}
                                  aria-hidden="true"
                                  className={`tree-node-guide ${continues ? "continues" : "ends"}`}
                                  data-tree-guide-index={index}
                                  style={{ "--tree-guide-left": `${index * 18 + 7}px` } as CSSProperties}
                                />
                              );
                            })}
                            <button
                              type="button"
                              className="table-task-toggle"
                              data-testid="table-node-task-toggle"
                              aria-label={node.completed ? "未完了に戻す" : "完了にする"}
                              data-completed={node.completed ? "true" : "false"}
                              onClick={(event) => toggleNodeCompleted(node.id, event)}
                            >
                              {node.completed ? "✓" : ""}
                            </button>
                            <span className="tree-node-name">{node.label}</span>
                          </div>
                        </td>
                        <td>{node.detail}</td>
                        <td>{node.children?.length ?? 0}</td>
                        <td>{node.attachments?.length ?? 0}</td>
                        <td>{node.structuralId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <svg
                ref={svgRef}
                data-testid="mind-map"
                className={`mind-map ${layoutMode} ${isPanning ? "panning" : ""}`}
                viewBox={`0 0 ${canvasViewport.width} ${canvasViewport.height}`}
                preserveAspectRatio={layoutMode === "tree" ? "xMinYMin meet" : "xMidYMid meet"}
                role="img"
                aria-label="マインドマップ"
                onPointerDown={startCanvasPan}
                onPointerMove={moveCanvasPan}
                onPointerUp={stopCanvasPan}
                onPointerCancel={stopCanvasPan}
                onWheel={zoomCanvas}
                onClick={clearSelectionFromCanvas}
                onContextMenu={(event) => event.preventDefault()}
              >
                <g
                  ref={viewportLayerRef}
                  data-testid="viewport-layer"
                  transform={`translate(${canvasView.x}, ${canvasView.y}) scale(${canvasView.scale})`}
                >
                  <defs>
                    <pattern id="canvasGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                      <path className="grid-line" d="M 20 0 L 0 0 0 20" />
                    </pattern>
                    <pattern id="neonSpaceGrid" width="12" height="12" patternUnits="userSpaceOnUse">
                      <path className="neon-space-grid-line" d="M 12 0 L 0 0 0 12" />
                      <path className="neon-space-grid-cross" d="M 6 0 L 6 12 M 0 6 L 12 6" />
                    </pattern>
                    <pattern id="neonSpaceCoarseGrid" width="48" height="48" patternUnits="userSpaceOnUse">
                      <path className="neon-space-grid-coarse-line" d="M 48 0 L 0 0 0 48" />
                      <path className="neon-space-grid-coarse-cross" d="M 24 0 L 24 48 M 0 24 L 48 24" />
                    </pattern>
                    <filter id="neonSpaceWarp" x="-18%" y="-18%" width="136%" height="136%">
                      <feTurbulence type="fractalNoise" baseFrequency="0.025 0.075" numOctaves="2" seed="8" result="spaceNoise" />
                      <feDisplacementMap in="SourceGraphic" in2="spaceNoise" scale="12" xChannelSelector="R" yChannelSelector="G" />
                    </filter>
                  </defs>
                  <rect
                    className="canvas-grid"
                    x={-canvasViewport.width}
                    y={-canvasViewport.height}
                    width={canvasViewport.width * 3}
                    height={canvasViewport.height * 3}
                    fill="url(#canvasGrid)"
                  />
                  <g className="edges">
                    {renderedNormalEdgePaths.map((edge) => (
                      <path
                        key={edge.key}
                        className={`edge-path ${edge.kind === "shared-tree" ? "edge-shared-tree" : ""}`}
                        data-edge-id={edge.key}
                        data-edge-kind={edge.kind}
                        d={edge.d}
                      />
                    ))}
                  </g>

                  {neonSelectionEdges.length > 0 && (
                    <g className="neon-selection-edge-layer" data-testid="neon-selection-edge-layer" aria-hidden="true">
                      {neonSelectionEdges.map((edge) => (
                        <g
                          key={edge.edgeKey}
                          className="neon-selection-edge"
                          data-testid="neon-selection-edge"
                          data-edge-id={edge.edgeKey}
                          data-depth={edge.depth}
                          style={{ "--selection-edge-delay": `${Math.min(edge.depth - 1, 6) * 135}ms` } as CSSProperties}
                        >
                          <path className="neon-selection-edge-glow" d={edge.path} pathLength={100} />
                          <path className="neon-selection-edge-flow" d={edge.path} pathLength={100} />
                        </g>
                      ))}
                    </g>
                  )}

                  {themeMode === "neon" && neonCompletionPulses.length > 0 && (
                    <g className="neon-completion-pulse-layer" data-testid="neon-completion-pulse-layer" aria-hidden="true">
                      {neonCompletionPulses.map((pulse) => (
                        <g
                          key={pulse.id}
                          className="neon-completion-pulse"
                          data-testid="neon-completion-pulse"
                          data-edge-id={pulse.edgeKey}
                          data-depth={pulse.depth}
                          style={{ "--pulse-delay": `${(pulse.depth - 1) * 130}ms` } as CSSProperties}
                        >
                          <path className="neon-completion-pulse-trail" d={pulse.path} pathLength={100} />
                          <path className="neon-completion-pulse-core" d={pulse.path} pathLength={100} />
                        </g>
                      ))}
                    </g>
                  )}

                  {themeMode === "neon" && neonWaves.length > 0 && (
                    <g className="neon-wave-layer" data-testid="neon-wave-layer" aria-hidden="true">
                      {neonWaves.map((wave) => (
                        <g
                          key={wave.id}
                          className={`neon-wave ${wave.kind}`}
                          data-testid="neon-wave"
                          data-wave-x={wave.x}
                          data-wave-y={wave.y}
                        >
                          <clipPath id={`neon-space-lens-${wave.id}`}>
                            <ellipse cx={wave.x} cy={wave.y} rx={wave.rx} ry={wave.ry} />
                          </clipPath>
                          <g className="neon-space-lens" clipPath={`url(#neon-space-lens-${wave.id})`}>
                            <rect
                              className="neon-space-grid"
                              x={wave.gridX}
                              y={wave.gridY}
                              width={wave.gridWidth}
                              height={wave.gridHeight}
                              fill="url(#neonSpaceGrid)"
                              filter="url(#neonSpaceWarp)"
                            />
                            <rect
                              className="neon-space-grid-coarse"
                              x={wave.gridX}
                              y={wave.gridY}
                              width={wave.gridWidth}
                              height={wave.gridHeight}
                              fill="url(#neonSpaceCoarseGrid)"
                              filter="url(#neonSpaceWarp)"
                            />
                            <ellipse className="neon-space-click-core" cx={wave.x} cy={wave.y} rx={Math.min(wave.rx * 0.12, 84)} ry={Math.min(wave.ry * 0.12, 60)} />
                            <ellipse className="neon-space-sheen" cx={wave.x} cy={wave.y} rx={wave.rx * 0.82} ry={wave.ry * 0.7} />
                            <ellipse className="neon-space-secondary" cx={wave.x} cy={wave.y} rx={wave.rx * 0.58} ry={wave.ry * 0.48} />
                          </g>
                          <ellipse className="neon-space-outline" cx={wave.x} cy={wave.y} rx={wave.rx} ry={wave.ry} />
                        </g>
                      ))}
                    </g>
                  )}

                  <g className="nodes">
                    {layout.nodes.map((node) => {
                      const isCollapsed = collapsedNodeIds.has(node.id);
                      const hasChildren = Boolean(findNode(map, node.id)?.children?.length);
                      const isRadial = layoutMode === "radial";
                      const nodeSize = nodeDimensions(node, layoutMode);
                      const taskTogglePosition = isRadial ? "translate(12, 13)" : "translate(5, 7)";
                      const textX = isRadial ? radialTextX : treeTextX;
                      const labelY = isRadial ? 19 : 17;
                      const hasAttachments = Boolean(node.attachments?.length);
                      const detailX = hasAttachments
                        ? (isRadial ? radialAttachmentBadgeX + radialBadgeSize + radialBadgeGap : treeTextX)
                        : textX;
                      const detailY = hasAttachments ? (isRadial ? 38 : 36) : isRadial ? 33 : 33;
                      const attachmentBadgeX = isRadial ? radialAttachmentBadgeX : treeAttachmentBadgeX;
                      const attachmentBadgeY = isRadial ? radialAttachmentBadgeY : treeAttachmentBadgeY;
                      const badgeY = isRadial ? 18 : 6;
                      const collapseBadgeX = nodeSize.width - (isRadial ? radialNodePaddingX + radialBadgeSize : 16);
                      const addButtonX = nodeSize.width - nodeAddButtonSize - nodeAddButtonGap;
                      const addButtonY = nodeSize.height - nodeAddButtonSize - (isRadial ? 2 : nodeAddButtonGap);
                      const rightBadgeX = hasChildren
                        ? collapseBadgeX
                        : nodeSize.width - (isRadial ? radialNodePaddingX : treeBadgeGap + treeBadgeSize);
                      const availableLabelWidth = Math.max(0, rightBadgeX - nodeTextBadgeGap - textX);
                      const detailGuardX = Math.min(rightBadgeX, addButtonX);
                      const availableDetailWidth = Math.max(0, detailGuardX - nodeTextBadgeGap - detailX);
                      const safeLabel = nodeDisplayLabel(node);
                      const safeDetail = nodeDisplayDetail(node);
                      const displayLabel = truncateSvgText(safeLabel, availableLabelWidth, isRadial ? 11 : 12, true);
                      const displayDetail = truncateSvgText(safeDetail, availableDetailWidth, isRadial ? 9 : 10);
                      const selectedPathDepth = selectedPathDepths.get(node.id);
                      const isSelectedPathNode = themeMode === "neon" && selectedPathDepth !== undefined;
                      const selectionDelay = `${Math.min(selectedPathDepth ?? 0, 6) * 140 + (node.index % 3) * 38}ms`;
                      const neonSelectionRunners = Array.from({ length: neonSelectionRunnerCount }, (_, runnerIndex) => {
                        const speedSeed = (node.index * 19 + (selectedPathDepth ?? 0) * 11 + runnerIndex * 23) % 37;
                        const runnerJitter = pseudoRandomUnit(speedSeed * 31 + runnerIndex * 17 + 7);
                        const sparkJitter = pseudoRandomUnit(speedSeed * 43 + runnerIndex * 29 + 101);
                        const phaseJitter = pseudoRandomUnit(speedSeed * 59 + runnerIndex * 37 + 211);
                        const runnerSpeedBase = node.completed ? 5.2 : 2.28;
                        const sparkSpeedBase = node.completed ? 4.6 : 1.92;
                        const orbitSpeed = node.completed ? neonSettings.completedOrbitSpeed : neonSettings.incompleteOrbitSpeed;
                        const runnerDuration = (runnerSpeedBase + runnerIndex * 0.41 + speedSeed * 0.012 + runnerJitter * 0.34) / orbitSpeed;
                        const sparkDuration = (sparkSpeedBase + runnerIndex * 0.35 + speedSeed * 0.009 + sparkJitter * 0.28) / orbitSpeed;
                        return {
                          id: runnerIndex + 1,
                          speedJitter: runnerJitter.toFixed(3),
                          style: {
                            "--selection-speed-jitter": runnerJitter.toFixed(3),
                            "--selection-phase-jitter": phaseJitter.toFixed(3),
                            "--selection-runner-delay": `${runnerIndex * -560 - speedSeed * 21 - Math.round(phaseJitter * 420)}ms`,
                            "--selection-runner-duration": `${runnerDuration.toFixed(3)}s`,
                            "--selection-spark-delay": `${runnerIndex * -430 - speedSeed * 17 - Math.round(sparkJitter * 340)}ms`,
                            "--selection-spark-duration": `${sparkDuration.toFixed(3)}s`,
                          } as CSSProperties,
                        };
                      });
                      return (
                      <g
                        key={node.id}
                        data-node-id={node.id}
                        data-selection-depth={isSelectedPathNode ? selectedPathDepth : undefined}
                        className={`map-node depth-${node.depth} ${selectedId === node.id ? "selected" : ""} ${isSelectedPathNode ? "selection-path" : ""} ${selectedPathDepth === 0 ? "selection-root" : ""} ${isCollapsed ? "collapsed" : ""} ${node.completed ? "completed" : ""} ${matchingNodeIds.has(node.id) ? "search-hit" : ""}`}
                        transform={`translate(${node.x}, ${node.y})`}
                        style={{ "--selection-delay": selectionDelay } as CSSProperties}
                        onClick={(event) => selectNodeFromMap(node.id, event)}
                        onContextMenu={(event) => openNodeMenu(node.id, event)}
                        tabIndex={0}
                        role="button"
                        aria-label={node.label}
                      >
                        <title>{node.detail ? `${node.label} - ${node.detail}` : node.label}</title>
                        {layoutMode === "radial" ? (
                          <ellipse
                            className="node-shape"
                            cx={nodeSize.width / 2}
                            cy={nodeSize.height / 2}
                            rx={nodeSize.width / 2}
                            ry={nodeSize.height / 2}
                          />
                        ) : (
                          <rect className="node-shape" width={nodeSize.width} height={nodeSize.height} rx="3" />
                        )}
                        {isSelectedPathNode && (
                          <g
                            className="neon-selection-orbit"
                            data-testid="neon-selection-orbit"
                            aria-hidden="true"
                          >
                            {layoutMode === "radial" ? (
                              <>
                                <ellipse
                                  className="neon-selection-halo"
                                  cx={nodeSize.width / 2}
                                  cy={nodeSize.height / 2}
                                  rx={nodeSize.width / 2 + 4}
                                  ry={nodeSize.height / 2 + 4}
                                  pathLength={100}
                                />
                                {neonSelectionRunners.map((runner) => (
                                  <g
                                    key={runner.id}
                                    data-orbit-runner={runner.id}
                                    data-speed-jitter={runner.speedJitter}
                                    style={runner.style}
                                  >
                                    <ellipse
                                      className="neon-selection-runner"
                                      cx={nodeSize.width / 2}
                                      cy={nodeSize.height / 2}
                                      rx={nodeSize.width / 2 + 4}
                                      ry={nodeSize.height / 2 + 4}
                                      pathLength={100}
                                    />
                                    <ellipse
                                      className="neon-selection-sparks"
                                      cx={nodeSize.width / 2}
                                      cy={nodeSize.height / 2}
                                      rx={nodeSize.width / 2 + 5.4}
                                      ry={nodeSize.height / 2 + 5.4}
                                      pathLength={100}
                                    />
                                  </g>
                                ))}
                              </>
                            ) : (
                              <>
                                <rect
                                  className="neon-selection-halo"
                                  x="-3"
                                  y="-3"
                                  width={nodeSize.width + 6}
                                  height={nodeSize.height + 6}
                                  rx="5"
                                  pathLength={100}
                                />
                                {neonSelectionRunners.map((runner) => (
                                  <g
                                    key={runner.id}
                                    data-orbit-runner={runner.id}
                                    data-speed-jitter={runner.speedJitter}
                                    style={runner.style}
                                  >
                                    <rect
                                      className="neon-selection-runner"
                                      x="-3"
                                      y="-3"
                                      width={nodeSize.width + 6}
                                      height={nodeSize.height + 6}
                                      rx="5"
                                      pathLength={100}
                                    />
                                    <rect
                                      className="neon-selection-sparks"
                                      x="-4.4"
                                      y="-4.4"
                                      width={nodeSize.width + 8.8}
                                      height={nodeSize.height + 8.8}
                                      rx="6"
                                      pathLength={100}
                                    />
                                  </g>
                                ))}
                              </>
                            )}
                          </g>
                        )}
                        <g
                          className="task-toggle"
                          data-testid="node-task-toggle"
                          data-completed={node.completed ? "true" : "false"}
                          transform={taskTogglePosition}
                          onClick={(event) => toggleNodeCompleted(node.id, event)}
                          role="button"
                          aria-label={node.completed ? "未完了に戻す" : "完了にする"}
                        >
                          <title>{node.completed ? "未完了に戻す" : "完了にする"}</title>
                          <rect width="10" height="10" rx="1.5" />
                          {node.completed && <path d="M 2.2 5.1 L 4.2 7.1 L 8 2.9" />}
                        </g>
                        <text x={textX} y={labelY} className="node-label">
                          <title>{node.label}</title>
                          {displayLabel}
                        </text>
                        <text x={detailX} y={detailY} className="node-detail">
                          <title>{node.detail}</title>
                          {displayDetail}
                        </text>
                        {hasAttachments && (
                          <g className="attachment-badge" transform={`translate(${attachmentBadgeX}, ${attachmentBadgeY})`}>
                            <rect width="12" height="12" rx="2" />
                            <text x="6" y="9">
                              F
                            </text>
                          </g>
                        )}
                        {hasChildren && (
                          <g
                            className="collapse-badge"
                            data-testid="node-collapse-toggle"
                            transform={`translate(${collapseBadgeX}, ${badgeY})`}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setSelectedId(node.id);
                              toggleCollapsed(node.id);
                            }}
                            role="button"
                            aria-label={isCollapsed ? "配下を展開" : "配下を折りたたむ"}
                          >
                            <rect width="12" height="12" rx="2" />
                            <text x="6" y="9">
                              {isCollapsed ? "+" : "-"}
                            </text>
                          </g>
                        )}
                        <g
                          className="node-add-child"
                          data-testid="node-add-child"
                          data-parent-node-id={node.id}
                          transform={`translate(${addButtonX}, ${addButtonY})`}
                          onClick={(event) => createChildNodeFromMapButton(node.id, event)}
                          onKeyDown={(event) => handleAddChildKeyDown(node.id, event)}
                          role="button"
                          tabIndex={0}
                          aria-label={`${node.label}に子ノードを追加`}
                        >
                          <title>子ノードを追加</title>
                          <rect width={nodeAddButtonSize} height={nodeAddButtonSize} rx="3" />
                          <path
                            d={`M ${nodeAddButtonSize / 2} 4 L ${nodeAddButtonSize / 2} ${nodeAddButtonSize - 4} M 4 ${nodeAddButtonSize / 2} L ${nodeAddButtonSize - 4} ${nodeAddButtonSize / 2}`}
                          />
                        </g>
                      </g>
                    );
                    })}
                  </g>
                </g>
              </svg>
            )}
          </div>
        </section>
        )}
        {workbenchPanelVisibility.notes && (
        <aside className="notes-panel" data-testid="node-notes-panel">
          <div className="pane-title compact">
            <span>追加情報・備考</span>
            <FileText size={13} />
          </div>
          <div className="copy-field-wrap notes-copy-wrap">
            <textarea
              data-testid="node-notes"
              value={selectedSourceNode?.notes ?? ""}
              disabled={!selectedSourceNode}
              placeholder={selectedSourceNode ? "このノードの追加情報、備考、作業メモを入力" : "ノード未選択"}
              onChange={(event) => selectedSourceNode && updateNodeNotes(selectedSourceNode.id, event.target.value)}
            />
            <button
              type="button"
              className={`copy-field-button ${copiedField === "node-notes" ? "copied" : ""}`}
              data-testid="copy-node-notes"
              disabled={!selectedSourceNode}
              title={copiedField === "node-notes" ? "コピーしました" : "追加情報・備考をコピー"}
              aria-label={copiedField === "node-notes" ? "追加情報・備考をコピーしました" : "追加情報・備考をコピー"}
              onClick={() => copyTextToClipboard("node-notes", selectedSourceNode?.notes ?? "")}
            >
              {copiedField === "node-notes" ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </div>
        </aside>
        )}
        {workbenchPanelVisibility.property && (
        <aside className="right-pane" data-testid="property-pane">
          <section className={`panel-section property-section ${detailPanelCollapsed.property ? "collapsed" : ""}`}>
            <button
              type="button"
              className="pane-title panel-toggle"
              data-testid="toggle-property-panel"
              onClick={() => toggleDetailPanel("property")}
              aria-expanded={!detailPanelCollapsed.property}
            >
              <span>プロパティ</span>
              {detailPanelCollapsed.property ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
            </button>
            {!detailPanelCollapsed.property && (
              <div className="property-grid panel-body">
                <label>
                  <span>ID</span>
                  <input value={selectedNode?.structuralId ?? ""} readOnly disabled={!selectedSourceNode} />
                </label>
                <label>
                  <span>名称</span>
                  <div className="copy-field-wrap">
                    <input
                      data-testid="property-name"
                      value={selectedSourceNode ? clampText(selectedSourceNode.label, maxNodeLabelLength) : ""}
                      disabled={!selectedSourceNode}
                      maxLength={maxNodeLabelLength}
                      onChange={(event) =>
                        selectedSourceNode && updateNodeLabel(selectedSourceNode.id, event.target.value)
                      }
                    />
                    <button
                      type="button"
                      className={`copy-field-button ${copiedField === "property-name" ? "copied" : ""}`}
                      data-testid="copy-property-name"
                      disabled={!selectedSourceNode}
                      title={copiedField === "property-name" ? "コピーしました" : "名称をコピー"}
                      aria-label={copiedField === "property-name" ? "名称をコピーしました" : "名称をコピー"}
                      onClick={() =>
                        copyTextToClipboard(
                          "property-name",
                          selectedSourceNode ? clampText(selectedSourceNode.label, maxNodeLabelLength) : "",
                        )
                      }
                    >
                      {copiedField === "property-name" ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </div>
                </label>
                <label>
                  <span>説明</span>
                  <div className="copy-field-wrap">
                    <textarea
                      data-testid="property-detail"
                      value={selectedSourceNode ? clampText(selectedSourceNode.detail, maxNodeDetailLength) : ""}
                      disabled={!selectedSourceNode}
                      maxLength={maxNodeDetailLength}
                      rows={3}
                      onChange={(event) =>
                        selectedSourceNode && updateNodeDetail(selectedSourceNode.id, event.target.value)
                      }
                    />
                    <button
                      type="button"
                      className={`copy-field-button ${copiedField === "property-detail" ? "copied" : ""}`}
                      data-testid="copy-property-detail"
                      disabled={!selectedSourceNode}
                      title={copiedField === "property-detail" ? "コピーしました" : "説明をコピー"}
                      aria-label={copiedField === "property-detail" ? "説明をコピーしました" : "説明をコピー"}
                      onClick={() =>
                        copyTextToClipboard(
                          "property-detail",
                          selectedSourceNode ? clampText(selectedSourceNode.detail, maxNodeDetailLength) : "",
                        )
                      }
                    >
                      {copiedField === "property-detail" ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </div>
                </label>
                <label>
                  <span>状態</span>
                  <select
                    data-testid="property-status"
                    value={selectedSourceNode ? (selectedSourceNode.completed ? "completed" : "incomplete") : ""}
                    disabled={!selectedSourceNode}
                    onChange={(event) =>
                      selectedSourceNode && updateNodeCompleted(selectedSourceNode.id, event.target.value === "completed")
                    }
                  >
                    {!selectedSourceNode && <option value=""></option>}
                    <option value="incomplete">未完了</option>
                    <option value="completed">完了済み</option>
                  </select>
                </label>
                <label>
                  <span>階層</span>
                  <input value={selectedNode?.depth ?? ""} readOnly disabled={!selectedSourceNode} />
                </label>
                <label>
                  <span>子ノード</span>
                  <input value={selectedSourceNode ? childCount : ""} readOnly disabled={!selectedSourceNode} />
                </label>
                <div className="property-actions">
                  <button
                    data-testid="attach-file"
                    disabled={!selectedSourceNode}
                    onClick={() => selectedSourceNode && attachLocalFiles(selectedSourceNode.id)}
                  >
                    <Paperclip size={14} />
                    <span>ファイル</span>
                  </button>
                  <button
                    data-testid="attach-folder"
                    disabled={!selectedSourceNode}
                    onClick={() => selectedSourceNode && attachLocalFolders(selectedSourceNode.id)}
                  >
                    <FolderOpen size={14} />
                    <span>フォルダー</span>
                  </button>
                  <button
                    data-testid="attach-url"
                    disabled={!selectedSourceNode}
                    onClick={() => selectedSourceNode && attachUrl(selectedSourceNode.id)}
                  >
                    <ExternalLink size={14} />
                    <span>URL</span>
                  </button>
                  <button
                    data-testid="open-file"
                    disabled={!selectedSourceNode?.attachments?.length}
                    onClick={() => selectedSourceNode && openFirstAttachedFile(selectedSourceNode.id)}
                  >
                    <ExternalLink size={14} />
                    <span>先頭を開く</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className={`panel-section file-list ${detailPanelCollapsed.files ? "collapsed" : ""}`} data-testid="attached-file-list">
            <button
              type="button"
              className="pane-title compact panel-toggle"
              data-testid="toggle-files-panel"
              onClick={() => toggleDetailPanel("files")}
              aria-expanded={!detailPanelCollapsed.files}
            >
              <span>紐づきファイル</span>
              {detailPanelCollapsed.files ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
            </button>
            {!detailPanelCollapsed.files && (
              <div className="panel-body">
                <table>
                  <thead>
                    <tr>
                      <th>種別</th>
                      <th>名前</th>
                      <th>リンク先</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedSourceNode?.attachments ?? []).map((file) => {
                      const attachment = normalizeAttachment(file);
                      return (
                      <tr
                        key={attachmentTarget(attachment)}
                        data-testid="attached-file-row"
                        data-file-path={attachmentTarget(attachment)}
                        onContextMenu={(event) => selectedSourceNode && openFileMenu(selectedSourceNode.id, file, event)}
                      >
                        <td>{attachment.type === "url" ? "URL" : attachment.type === "folder" ? "フォルダー" : "ファイル"}</td>
                        <td>{attachment.name}</td>
                        <td>{attachmentTarget(attachment)}</td>
                      </tr>
                    );
                    })}
                    {(selectedSourceNode?.attachments?.length ?? 0) === 0 && (
                      <tr>
                        <td colSpan={3}>紐づきなし</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={`panel-section mini-table ${detailPanelCollapsed.children ? "collapsed" : ""}`} data-testid="child-node-list">
            <button
              type="button"
              className="pane-title compact panel-toggle"
              data-testid="toggle-children-panel"
              onClick={() => toggleDetailPanel("children")}
              aria-expanded={!detailPanelCollapsed.children}
            >
              <span>配下ノード</span>
              {detailPanelCollapsed.children ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
            </button>
            {!detailPanelCollapsed.children && (
              <div className="panel-body">
                <table>
                  <thead>
                    <tr>
                      <th>名前</th>
                      <th>説明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedSourceNode?.children ?? []).map((child) => (
                      <tr
                        key={child.id}
                        data-testid="child-node-row"
                        data-child-node-id={child.id}
                        className="clickable-row"
                        onClick={() => selectChildNodeFromList(child.id)}
                      >
                        <td>{child.label}</td>
                        <td>{child.detail}</td>
                      </tr>
                    ))}
                    {childCount === 0 && (
                      <tr>
                        <td colSpan={2}>配下なし</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section
            className={`panel-section neon-settings-section ${isNeonSettingsCollapsed ? "collapsed" : ""}`}
            data-testid="neon-settings-panel"
          >
            <button
              type="button"
              className="pane-title compact panel-toggle"
              data-testid="toggle-neon-settings-panel"
              onClick={() => setIsNeonSettingsCollapsed((collapsed) => !collapsed)}
              aria-expanded={!isNeonSettingsCollapsed}
            >
              <span>ネオン設定</span>
              {isNeonSettingsCollapsed ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
            </button>
            {!isNeonSettingsCollapsed && (
              <div className="neon-settings-grid panel-body">
                <div className="neon-setting-group">
                  <span className="neon-setting-title">ノード枠</span>
                  {renderNeonColorSetting("通常ノード枠", "nodeBorderColor", "neon-node-border-color")}
                  {renderNeonColorSetting(
                    "選択ノード枠",
                    "selectedNodeBorderColor",
                    "neon-selected-node-border-color",
                  )}
                </div>
                <div className="neon-setting-group">
                  <span className="neon-setting-title">ノード間ライン</span>
                  {renderNeonColorSetting("ノード間ライン", "edgeColor", "neon-edge-color")}
                  <label>
                    <span>明 {formatNeonPercent(neonSettings.edgeBrightness)}</span>
                    <input
                      type="range"
                      min="0.5"
                      max="1.5"
                      step="0.05"
                      data-testid="neon-edge-brightness"
                      value={neonSettings.edgeBrightness}
                      onChange={(event) => updateNeonNumberSetting("edgeBrightness", event.target.value, 0.5, 1.5)}
                    />
                  </label>
                  <label>
                    <span>透 {formatNeonPercent(neonSettings.edgeOpacity)}</span>
                    <input
                      type="range"
                      min="0.35"
                      max="1"
                      step="0.05"
                      data-testid="neon-edge-opacity"
                      value={neonSettings.edgeOpacity}
                      onChange={(event) => updateNeonNumberSetting("edgeOpacity", event.target.value, 0.35, 1)}
                    />
                  </label>
                </div>
                <div className="neon-setting-group">
                  <span className="neon-setting-title">選択線フロー</span>
                  {renderNeonColorSetting("選択線フロー", "selectionFlowColor", "neon-selection-flow-color")}
                  {renderNeonColorSetting("選択線グロー", "selectionGlowColor", "neon-selection-glow-color")}
                  <label>
                    <span>明 {formatNeonPercent(neonSettings.selectionFlowBrightness)}</span>
                    <input
                      type="range"
                      min="0.5"
                      max="1.5"
                      step="0.05"
                      data-testid="neon-selection-flow-brightness"
                      value={neonSettings.selectionFlowBrightness}
                      onChange={(event) => updateNeonNumberSetting("selectionFlowBrightness", event.target.value, 0.5, 1.5)}
                    />
                  </label>
                  <label>
                    <span>透 {formatNeonPercent(neonSettings.selectionFlowOpacity)}</span>
                    <input
                      type="range"
                      min="0.35"
                      max="1"
                      step="0.05"
                      data-testid="neon-selection-flow-opacity"
                      value={neonSettings.selectionFlowOpacity}
                      onChange={(event) => updateNeonNumberSetting("selectionFlowOpacity", event.target.value, 0.35, 1)}
                    />
                  </label>
                </div>
                <div className="neon-setting-group">
                  <span className="neon-setting-title">未完了巡回線</span>
                  {renderNeonColorSetting("未完了巡回線", "incompleteOrbitColor", "neon-incomplete-orbit-color")}
                  <label>
                    <span>明 {formatNeonPercent(neonSettings.incompleteOrbitBrightness)}</span>
                    <input
                      type="range"
                      min="0.5"
                      max="1.5"
                      step="0.05"
                      data-testid="neon-incomplete-orbit-brightness"
                      value={neonSettings.incompleteOrbitBrightness}
                      onChange={(event) => updateNeonNumberSetting("incompleteOrbitBrightness", event.target.value, 0.5, 1.5)}
                    />
                  </label>
                  <label>
                    <span>透 {formatNeonPercent(neonSettings.incompleteOrbitOpacity)}</span>
                    <input
                      type="range"
                      min="0.35"
                      max="1"
                      step="0.05"
                      data-testid="neon-incomplete-orbit-opacity"
                      value={neonSettings.incompleteOrbitOpacity}
                      onChange={(event) => updateNeonNumberSetting("incompleteOrbitOpacity", event.target.value, 0.35, 1)}
                    />
                  </label>
                  <label>
                    <span>速 {formatNeonSpeed(neonSettings.incompleteOrbitSpeed)}</span>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.1"
                      data-testid="neon-incomplete-orbit-speed"
                      value={neonSettings.incompleteOrbitSpeed}
                      onChange={(event) => updateNeonNumberSetting("incompleteOrbitSpeed", event.target.value, 0.5, 2)}
                    />
                  </label>
                </div>
                <div className="neon-setting-group">
                  <span className="neon-setting-title">完了巡回線</span>
                  {renderNeonColorSetting("完了巡回線", "completedOrbitColor", "neon-completed-orbit-color")}
                  <label>
                    <span>明 {formatNeonPercent(neonSettings.completedOrbitBrightness)}</span>
                    <input
                      type="range"
                      min="0.5"
                      max="1.5"
                      step="0.05"
                      data-testid="neon-completed-orbit-brightness"
                      value={neonSettings.completedOrbitBrightness}
                      onChange={(event) => updateNeonNumberSetting("completedOrbitBrightness", event.target.value, 0.5, 1.5)}
                    />
                  </label>
                  <label>
                    <span>透 {formatNeonPercent(neonSettings.completedOrbitOpacity)}</span>
                    <input
                      type="range"
                      min="0.35"
                      max="1"
                      step="0.05"
                      data-testid="neon-completed-orbit-opacity"
                      value={neonSettings.completedOrbitOpacity}
                      onChange={(event) => updateNeonNumberSetting("completedOrbitOpacity", event.target.value, 0.35, 1)}
                    />
                  </label>
                  <label>
                    <span>速 {formatNeonSpeed(neonSettings.completedOrbitSpeed)}</span>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.1"
                      data-testid="neon-completed-orbit-speed"
                      value={neonSettings.completedOrbitSpeed}
                      onChange={(event) => updateNeonNumberSetting("completedOrbitSpeed", event.target.value, 0.5, 2)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  data-testid="reset-neon-settings"
                  className="neon-settings-reset"
                  onClick={() => setNeonSettings(defaultNeonSettings)}
                >
                  <RefreshCcw size={14} />
                  <span>リセット</span>
                </button>
              </div>
            )}
          </section>
        </aside>
        )}
        {workbenchResizeHandles.map((handle) => (
          <div
            key={`${handle.left}-${handle.right}`}
            className={`resize-handle ${resizeHandleClassName(handle)}`}
            data-testid={resizeHandleTestId(handle)}
            onPointerDown={(event) => startWorkbenchResize(handle, event)}
            onPointerMove={moveWorkbenchResize}
            onPointerUp={stopWorkbenchResize}
            onPointerCancel={stopWorkbenchResize}
            role="separator"
            aria-label={`${workbenchPanelLabel(handle.left)}と${workbenchPanelLabel(handle.right)}の幅を調整`}
            aria-orientation="vertical"
            style={{ gridColumn: workbenchPanelGridColumns[handle.left] }}
          />
        ))}
      </section>

      <footer className="status-bar" data-testid="status-bar">
        <span>Ready</span>
        <span>Layout: {layoutStatusLabel(layoutMode)}</span>
        <span>Zoom: {Math.round(canvasView.scale * 100)}%</span>
        <span>Nodes: {flatNodes.length}</span>
        <span>Done: {completedCount}</span>
        <span>{fileStatus}</span>
        <span>{dbStatus}</span>
        <span>
          <FileText size={13} />
          Local prototype
        </span>
      </footer>

      {contextMenu && (
        <div
          className="context-menu"
          data-testid="node-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button data-testid="context-add-child" onClick={() => createChildNode(contextMenu.nodeId)}>
            <Plus size={14} />
            <span>子ノードを追加</span>
          </button>
          <button
            data-testid="context-toggle-collapse"
            disabled={contextMenuChildCount === 0}
            onClick={() => toggleCollapsed(contextMenu.nodeId)}
          >
            {contextMenuCollapsed ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
            <span>{contextMenuCollapsed ? "配下を展開" : "配下を折りたたむ"}</span>
          </button>
          <button data-testid="context-attach-file" onClick={() => attachLocalFiles(contextMenu.nodeId)}>
            <Paperclip size={14} />
            <span>ファイルを紐づけ</span>
          </button>
          <button data-testid="context-attach-folder" onClick={() => attachLocalFolders(contextMenu.nodeId)}>
            <FolderOpen size={14} />
            <span>フォルダーを紐づけ</span>
          </button>
          <button data-testid="context-attach-url" onClick={() => attachUrl(contextMenu.nodeId)}>
            <ExternalLink size={14} />
            <span>URLを紐づけ</span>
          </button>
          <button
            data-testid="context-open-file"
            disabled={contextMenuAttachmentCount === 0}
            onClick={() => openFirstAttachedFile(contextMenu.nodeId)}
          >
            <ExternalLink size={14} />
            <span>先頭ファイルを開く</span>
          </button>
          <button
            data-testid="context-delete-node"
            disabled={contextMenu.nodeId === map.id}
            onClick={() => removeNode(contextMenu.nodeId)}
          >
            <Trash2 size={14} />
            <span>ノードを削除</span>
          </button>
        </div>
      )}
      {fileMenu && (
        <div
          className="context-menu"
          data-testid="file-context-menu"
          style={{ left: fileMenu.x, top: fileMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button data-testid="file-menu-open" onClick={() => openAttachedFile(fileMenu.file)}>
            <ExternalLink size={14} />
            <span>
              {normalizeAttachment(fileMenu.file).type === "url"
                ? "URLを開く"
                : normalizeAttachment(fileMenu.file).type === "folder"
                  ? "フォルダーを開く"
                  : "既定アプリで開く"}
            </span>
          </button>
          <button
            data-testid="file-menu-show-folder"
            disabled={normalizeAttachment(fileMenu.file).type !== "file"}
            onClick={() => showAttachedFileInFolder(fileMenu.file)}
          >
            <FolderOpen size={14} />
            <span>親フォルダーを開く</span>
          </button>
        </div>
      )}
      {rootTabMenu && (
        <div
          className="context-menu"
          data-testid="root-tab-context-menu"
          style={{ left: rootTabMenu.x, top: rootTabMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button data-testid="root-tab-rename" onClick={() => renameRootTab(rootTabMenu.mapId)}>
            <SquarePen size={14} />
            <span>名称を変更</span>
          </button>
          <button
            data-testid="root-tab-close-menu"
            disabled={maps.length <= 1}
            onClick={(event) => closeRootTab(rootTabMenu.mapId, event)}
          >
            <Archive size={14} />
            <span>アーカイブへ移動</span>
          </button>
          <button data-testid="root-tab-select" onClick={() => switchRootTab(rootTabMenu.mapId)}>
            <FolderTree size={14} />
            <span>{rootTabMenuMap?.title ?? "このタブを開く"}</span>
          </button>
        </div>
      )}
      {isRootManagerOpen && (
        <div className="modal-backdrop" data-testid="root-manager-modal" onClick={() => setIsRootManagerOpen(false)}>
          <section className="root-manager-dialog" role="dialog" aria-modal="true" aria-label="ルートノード管理" onClick={(event) => event.stopPropagation()}>
            <header className="modal-header">
              <div>
                <strong>ルートノード管理</strong>
                <span>{maps.length} roots</span>
              </div>
              <button data-testid="close-root-manager" title="閉じる" onClick={() => setIsRootManagerOpen(false)}>
                <X size={15} />
              </button>
            </header>
            <div className="root-manager-actions">
              <button data-testid="root-manager-add" onClick={createRootTab}>
                <Plus size={14} />
                <span>ルートを追加</span>
              </button>
            </div>
            <div className="root-manager-table">
              <table>
                <thead>
                  <tr>
                    <th>状態</th>
                    <th>名称</th>
                    <th>ノード</th>
                    <th>完了</th>
                    <th>ID</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {maps.map((mindMap) => {
                    const nodes = flattenNodes(mindMap.root);
                    const done = nodes.filter((node) => node.completed).length;
                    return (
                      <tr
                        key={mindMap.id}
                        data-testid="root-manager-row"
                        data-map-id={mindMap.id}
                        className={mindMap.id === activeMapId ? "active" : ""}
                      >
                        <td>{mindMap.id === activeMapId ? "表示中" : ""}</td>
                        <td>{mindMap.title}</td>
                        <td>{nodes.length}</td>
                        <td>{done}</td>
                        <td>{nodes[0]?.structuralId ?? "1"}</td>
                        <td>
                          <div className="row-actions">
                            <button data-testid="root-manager-select" onClick={() => switchRootTab(mindMap.id)}>
                              開く
                            </button>
                            <button data-testid="root-manager-rename" onClick={() => renameRootTab(mindMap.id)}>
                              変更
                            </button>
                            <button
                              data-testid="root-manager-close"
                              disabled={maps.length <= 1}
                              onClick={(event) => closeRootTab(mindMap.id, event)}
                            >
                              アーカイブ
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      {isArchiveManagerOpen && (
        <div className="modal-backdrop" data-testid="archive-manager-modal" onClick={() => setIsArchiveManagerOpen(false)}>
          <section className="root-manager-dialog" role="dialog" aria-modal="true" aria-label="アーカイブ管理" onClick={(event) => event.stopPropagation()}>
            <header className="modal-header">
              <div>
                <strong>アーカイブ管理</strong>
                <span>{archivedMaps.length} archived</span>
              </div>
              <button data-testid="close-archive-manager" title="閉じる" onClick={() => setIsArchiveManagerOpen(false)}>
                <X size={15} />
              </button>
            </header>
            <div className="root-manager-actions">
              <span className="archive-note">閉じたルートノードはここに残ります。</span>
            </div>
            <div className="root-manager-table">
              <table>
                <thead>
                  <tr>
                    <th>名称</th>
                    <th>ノード</th>
                    <th>完了</th>
                    <th>ID</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {archivedMaps.map((mindMap) => {
                    const nodes = flattenNodes(mindMap.root);
                    const done = nodes.filter((node) => node.completed).length;
                    return (
                      <tr key={mindMap.id} data-testid="archive-manager-row" data-map-id={mindMap.id}>
                        <td>{mindMap.title}</td>
                        <td>{nodes.length}</td>
                        <td>{done}</td>
                        <td>{nodes[0]?.structuralId ?? "1"}</td>
                        <td>
                          <div className="row-actions">
                            <button data-testid="archive-manager-restore" onClick={() => restoreArchivedRoot(mindMap.id)}>
                              復元
                            </button>
                            <button data-testid="archive-manager-delete" onClick={() => deleteArchivedRoot(mindMap.id)}>
                              完全削除
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {archivedMaps.length === 0 && (
                    <tr data-testid="archive-manager-empty">
                      <td colSpan={5}>アーカイブなし</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
