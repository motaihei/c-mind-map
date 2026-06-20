import { expect, test } from "@playwright/test";

async function visibleNodeCount(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const canvasFrame = document.querySelector('[data-testid="canvas-frame"]');
    const canvasRect = canvasFrame?.getBoundingClientRect();
    if (!canvasRect) {
      return 0;
    }

    return Array.from(document.querySelectorAll(".map-node")).filter((node) => {
      const rect = node.getBoundingClientRect();
      return (
        rect.right > canvasRect.left &&
        rect.left < canvasRect.right &&
        rect.bottom > canvasRect.top &&
        rect.top < canvasRect.bottom
      );
    }).length;
  });
}

async function waitForStateSaved(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("status-bar")).toContainText(/DB: (saved|synced)/);
}

async function waitForStateStoreReady(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("status-bar")).toContainText(/DB: (connected|saved|synced|local fallback)/);
}

async function waitForSharedState(
  page: import("@playwright/test").Page,
  predicate: (state: any) => boolean,
  timeout = 30_000,
) {
  await expect
    .poll(async () => {
      const state = await readSharedState(page);
      return predicate(state);
    }, { timeout, intervals: [100, 250, 500, 1000] })
    .toBe(true);
}

async function readSharedSnapshot(page: import("@playwright/test").Page) {
  const response = await page.request.get("http://127.0.0.1:5174/state");
  return response.json();
}

async function readSharedState(page: import("@playwright/test").Page) {
  const payload = await readSharedSnapshot(page);
  return payload.state;
}

async function waitForSharedStateStable(
  page: import("@playwright/test").Page,
  predicate: (state: any) => boolean,
  stableForMs = 800,
) {
  await expect
    .poll(async () => {
      const before = await readSharedSnapshot(page);
      if (!predicate(before.state)) {
        return false;
      }
      await page.waitForTimeout(stableForMs);
      const after = await readSharedSnapshot(page);
      return before.revision === after.revision && predicate(after.state);
    }, { timeout: 30_000, intervals: [250, 500, 1000] })
    .toBe(true);
}

async function clickCanvasBackground(page: import("@playwright/test").Page) {
  const point = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="mind-map"]');
    const rect = canvas?.getBoundingClientRect();
    if (!rect) {
      return null;
    }

    for (let y = rect.bottom - 16; y >= rect.top + 16; y -= 18) {
      for (let x = rect.right - 16; x >= rect.left + 16; x -= 18) {
        const element = document.elementFromPoint(x, y);
        if (element instanceof SVGElement && element.classList.contains("canvas-grid")) {
          return { x, y };
        }
      }
    }

    return null;
  });

  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

function findNodeInState(node: any, nodeId: string): any {
  if (node.id === nodeId) {
    return node;
  }

  for (const child of node.children ?? []) {
    const found = findNodeInState(child, nodeId);
    if (found) {
      return found;
    }
  }

  return undefined;
}

function countNodesInState(node: any): number {
  return 1 + (node.children ?? []).reduce((total: number, child: any) => total + countNodesInState(child), 0);
}

function visibleSvgText(selector: string) {
  const element = document.querySelector(selector);
  return Array.from(element?.childNodes ?? [])
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "")
    .join("")
    .trim();
}

test.beforeEach(async ({ page }) => {
  await page.request.post("http://127.0.0.1:5174/reset").catch(() => undefined);
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("__c_mind_map_e2e_ready")) {
      window.localStorage.clear();
      window.sessionStorage.setItem("__c_mind_map_e2e_ready", "true");
    }
    window.cMindMap = {
      chooseFile: async () => [
        { path: "C:\\tmp\\sample.txt", name: "sample.txt" },
        { path: "C:\\tmp\\notes.md", name: "notes.md" },
      ],
      chooseFolder: async () => [
        { path: "C:\\tmp\\project", name: "project" },
      ],
      openFile: async (filePath: string) => {
        window.__openedFilePath = filePath;
        return { ok: true };
      },
      showInFolder: async (filePath: string) => {
        window.__shownFilePath = filePath;
        return { ok: true };
      },
      openUrl: async (url: string) => {
        window.__openedUrl = url;
        return { ok: true };
      },
      exportMarkdown: async (fileName: string, content: string) => {
        window.__exportedMarkdown = { fileName, content };
        return { ok: true, path: `C:\\tmp\\${fileName}`, name: fileName };
      },
    };
  });
  await page.goto("/");
});

test("初期表示で業務アプリ型レイアウトとツリーマップが表示される", async ({ page }) => {
  await expect(page.getByTestId("tool-bar")).toBeVisible();
  await expect(page.getByTestId("outline-pane")).toBeVisible();
  await expect(page.getByTestId("property-pane")).toBeVisible();
  await expect(page.getByTestId("mind-map")).toBeVisible();
  await expect(page.locator(".map-node")).toHaveCount(28);
  await expect(page.getByTestId("status-bar")).toContainText("Layout: tree");

  const rootBox = await page.locator('[data-node-id="root"]').boundingBox();
  const childBox = await page.locator('[data-node-id="research"]').boundingBox();

  expect(rootBox).not.toBeNull();
  expect(childBox).not.toBeNull();
  expect(childBox!.x).toBeGreaterThan(rootBox!.x);
  expect(Math.abs(childBox!.y - rootBox!.y)).toBeLessThan(1);
});

test("初期サンプルマップは深い階層と多様なノード設定を持つ", async ({ page }) => {
  const state = await readSharedState(page);
  const root = state.maps[0].root;
  const attachmentSamples = findNodeInState(root, "attachment-samples");
  const longDetailNode = findNodeInState(root, "node-detail-long");
  const completedNode = findNodeInState(root, "link-done-sample");
  const folderAttachmentNode = findNodeInState(root, "file-local-policy");

  expect(root.children.map((child: any) => child.id)).toEqual(["research", "structure", "output", "view"]);
  expect(findNodeInState(root, "tree-deep-branch")).toEqual(
    expect.objectContaining({
      label: "深い枝の表示",
      detail: "孫ノード以降の確認",
    }),
  );
  expect(longDetailNode?.detail.length).toBeGreaterThan(45);
  expect(longDetailNode?.notes).toContain("Markdown出力");
  expect(completedNode?.completed).toBe(true);
  expect(folderAttachmentNode?.attachments?.map((attachment: any) => attachment.type)).toEqual(["file", "folder"]);
  expect(attachmentSamples?.notes).toContain("ローカルファイル、URL、フォルダー");
  expect(attachmentSamples?.attachments?.map((attachment: any) => attachment.type)).toEqual([
    "file",
    "file",
    "file",
    "file",
    "url",
    "url",
    "folder",
    "folder",
  ]);
  expect(attachmentSamples?.children?.map((child: any) => child.id)).toEqual([
    "attachment-local-files",
    "attachment-reference-urls",
    "attachment-folders",
  ]);
});

test("ノードホバーの追加ボタンから対象ノードの子を追加できる", async ({ page }) => {
  const parentNode = page.locator('[data-node-id="research"]');
  const addButton = parentNode.getByTestId("node-add-child");

  await expect(addButton).toHaveCSS("opacity", "0");
  await expect(addButton).toHaveCSS("pointer-events", "none");

  await parentNode.hover();

  await expect(addButton).toHaveCSS("opacity", "1");
  await expect(addButton).toHaveCSS("pointer-events", "auto");

  const treeButtonMetrics = await parentNode.evaluate((node) => {
    const overlaps = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const shape = node.querySelector(".node-shape")?.getBoundingClientRect();
    const add = node.querySelector('[data-testid="node-add-child"]')?.getBoundingClientRect();
    const label = node.querySelector(".node-label")?.getBoundingClientRect();
    const detail = node.querySelector(".node-detail")?.getBoundingClientRect();
    const collapse = node.querySelector(".collapse-badge")?.getBoundingClientRect();

    return {
      found: Boolean(shape && add),
      insideShape: Boolean(
        shape &&
          add &&
          add.left >= shape.left &&
          add.right <= shape.right + 1 &&
          add.top >= shape.top &&
          add.bottom <= shape.bottom + 1,
      ),
      rightBottom: Boolean(
        shape &&
          add &&
          shape.right - add.right <= 5 &&
          shape.bottom - add.bottom <= 5,
      ),
      overlapsLabel: Boolean(add && label && overlaps(add, label)),
      overlapsDetail: Boolean(add && detail && overlaps(add, detail)),
      overlapsCollapse: Boolean(add && collapse && overlaps(add, collapse)),
    };
  });

  expect(treeButtonMetrics).toEqual({
    found: true,
    insideShape: true,
    rightBottom: true,
    overlapsLabel: false,
    overlapsDetail: false,
    overlapsCollapse: false,
  });

  await addButton.click();

  await expect(page.locator(".map-node")).toHaveCount(29);
  await expect(page.getByTestId("property-name")).toHaveValue("新規ノード 1");
  await expect(page.locator('[data-node-id="research"]')).not.toHaveClass(/selected/);
  await expect(page.locator('[data-node-id="custom-1"]')).toHaveClass(/selected/);
  await expect
    .poll(async () => {
      const state = await readSharedState(page);
      return findNodeInState(state.maps[0].root, "research")?.children?.map((child: any) => child.id) ?? [];
    })
    .toEqual(["persona", "scene", "custom-1"]);

  await page.getByTestId("layout-radial").click();
  await expect(page.getByTestId("status-bar")).toContainText("Layout: radial");
  await waitForSharedState(page, (state) => state.layoutMode === "radial");

  const radialParentNode = page.locator('[data-node-id="research"]');
  await radialParentNode.hover();
  await expect(radialParentNode.getByTestId("node-add-child")).toHaveCSS("opacity", "1");

  const radialButtonMetrics = await radialParentNode.evaluate((node) => {
    const overlaps = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const shape = node.querySelector(".node-shape")?.getBoundingClientRect();
    const add = node.querySelector('[data-testid="node-add-child"]')?.getBoundingClientRect();
    const label = node.querySelector(".node-label")?.getBoundingClientRect();
    const detail = node.querySelector(".node-detail")?.getBoundingClientRect();
    const collapse = node.querySelector(".collapse-badge")?.getBoundingClientRect();

    return {
      found: Boolean(shape && add),
      insideShape: Boolean(
        shape &&
          add &&
          add.left >= shape.left &&
          add.right <= shape.right + 1 &&
          add.top >= shape.top &&
          add.bottom <= shape.bottom + 1,
      ),
      rightBottom: Boolean(
        shape &&
          add &&
          shape.right - add.right <= 6 &&
          shape.bottom - add.bottom <= 4,
      ),
      overlapsLabel: Boolean(add && label && overlaps(add, label)),
      overlapsDetail: Boolean(add && detail && overlaps(add, detail)),
      overlapsCollapse: Boolean(add && collapse && overlaps(add, collapse)),
    };
  });

  expect(radialButtonMetrics).toEqual({
    found: true,
    insideShape: true,
    rightBottom: true,
    overlapsLabel: false,
    overlapsDetail: false,
    overlapsCollapse: false,
  });
});

test("テーマ切り替えでダークとネオンが再読み込み後も維持される", async ({ page }) => {
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "light");
  await page.screenshot({ path: "output/playwright/light-mode.png", fullPage: true });

  await page.getByTestId("toggle-theme").click();

  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByTestId("toggle-theme")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("c-mind-map:theme:v1"))).toBe("dark");

  const darkCanvasStyles = await page.evaluate(() => {
    const canvasFrame = document.querySelector('[data-testid="canvas-frame"]');
    const nodeShape = document.querySelector(".map-node .node-shape");
    const edge = document.querySelector(".edges path");
    return {
      canvasBackground: canvasFrame ? getComputedStyle(canvasFrame).backgroundColor : "",
      nodeFill: nodeShape ? getComputedStyle(nodeShape).fill : "",
      edgeStroke: edge ? getComputedStyle(edge).stroke : "",
    };
  });

  expect(darkCanvasStyles.canvasBackground).not.toBe("rgb(248, 249, 251)");
  expect(darkCanvasStyles.nodeFill).not.toBe("rgb(244, 245, 246)");
  expect(darkCanvasStyles.edgeStroke).not.toBe("rgb(102, 116, 133)");
  await expect(page.locator(".map-node")).toHaveCount(28);
  await page.screenshot({ path: "output/playwright/dark-mode.png", fullPage: true });

  await page.getByTestId("toggle-theme").click();

  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");
  await expect(page.getByTestId("toggle-theme")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("toggle-theme")).toHaveAttribute("title", "ライトモードに切り替え");
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("c-mind-map:theme:v1"))).toBe("neon");

  const neonCanvasStyles = await page.evaluate(() => {
    const canvasFrame = document.querySelector('[data-testid="canvas-frame"]');
    const nodeShape = document.querySelector(".map-node .node-shape");
    const baseNodeShape = document.querySelector(".map-node:not(.selected) .node-shape");
    const edge = document.querySelector(".edges path");
    return {
      canvasBackground: canvasFrame ? getComputedStyle(canvasFrame).backgroundColor : "",
      nodeFill: nodeShape ? getComputedStyle(nodeShape).fill : "",
      nodeStroke: nodeShape ? getComputedStyle(nodeShape).stroke : "",
      baseNodeStroke: baseNodeShape ? getComputedStyle(baseNodeShape).stroke : "",
      edgeStroke: edge ? getComputedStyle(edge).stroke : "",
    };
  });

  expect(neonCanvasStyles.canvasBackground).not.toBe(darkCanvasStyles.canvasBackground);
  expect(neonCanvasStyles.nodeFill).not.toBe(darkCanvasStyles.nodeFill);
  expect(neonCanvasStyles.edgeStroke).not.toBe(darkCanvasStyles.edgeStroke);
  expect(neonCanvasStyles.nodeStroke).toContain("126, 247, 255");
  expect(neonCanvasStyles.baseNodeStroke).toContain("40, 239, 255");
  expect(neonCanvasStyles.edgeStroke).toContain("40, 239, 255");
  await expect(page.locator(".map-node")).toHaveCount(28);
  await page.screenshot({ path: "output/playwright/neon-mode.png", fullPage: true });

  await page.reload();

  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");
  await expect(page.getByTestId("toggle-theme")).toHaveAttribute("title", "ライトモードに切り替え");
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("c-mind-map:theme:v1"))).toBe("neon");
  await expect(page.locator(".map-node")).toHaveCount(28);
});

test("スクロールバー配色はテーマごとにパネルとリストへ反映される", async ({ page }) => {
  const readScrollbarStyles = async () =>
    page.evaluate(() => {
      const selectors = [".workbench", ".root-tabs", ".tree-grid", '[data-testid="child-node-list"] .panel-body'];
      return selectors.map((selector) => {
        const element = document.querySelector(selector);
        const styles = element ? getComputedStyle(element) : null;
        return {
          selector,
          scrollbarColor: styles?.scrollbarColor ?? "",
          scrollbarWidth: styles?.scrollbarWidth ?? "",
        };
      });
    });

  const lightStyles = await readScrollbarStyles();
  expect(lightStyles.every((styles) => styles.scrollbarColor.includes("174, 184, 195"))).toBe(true);
  expect(lightStyles.every((styles) => styles.scrollbarWidth === "thin")).toBe(true);

  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");

  const darkStyles = await readScrollbarStyles();
  expect(darkStyles.every((styles) => styles.scrollbarColor.includes("75, 90, 106"))).toBe(true);
  expect(darkStyles.every((styles) => styles.scrollbarColor.includes("22, 27, 33"))).toBe(true);
  expect(darkStyles.every((styles) => styles.scrollbarWidth === "thin")).toBe(true);

  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");

  const neonStyles = await readScrollbarStyles();
  expect(neonStyles.every((styles) => styles.scrollbarColor.includes("40, 239, 255"))).toBe(true);
  expect(neonStyles.every((styles) => styles.scrollbarColor.includes("7, 13, 22"))).toBe(true);
  expect(neonStyles.every((styles) => styles.scrollbarWidth === "thin")).toBe(true);
});

test("ノード操作ボタンの枠線色はテーマごとに完了トグルへ揃う", async ({ page }) => {
  const readStrokes = async () =>
    page.locator('[data-node-id="research"]').evaluate((node) => {
      const strokeOf = (selector: string) => {
        const element = node.querySelector(selector);
        return element ? getComputedStyle(element).stroke : "";
      };

      return {
        task: strokeOf('[data-testid="node-task-toggle"] rect'),
        collapse: strokeOf(".collapse-badge rect"),
        add: strokeOf('[data-testid="node-add-child"] rect'),
        attachment: strokeOf(".attachment-badge rect"),
      };
    });

  const light = await readStrokes();
  expect(light.task).toBe("rgb(79, 120, 144)");
  expect(light.collapse).toBe(light.task);
  expect(light.add).toBe(light.task);

  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
  const dark = await readStrokes();
  expect(dark.task).toBe("rgb(142, 201, 255)");
  expect(dark.collapse).toBe(dark.task);
  expect(dark.add).toBe(dark.task);

  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");
  const neon = await readStrokes();
  expect(neon.task).toBe("rgb(40, 239, 255)");
  expect(neon.collapse).toBe(neon.task);
  expect(neon.add).toBe(neon.task);
  expect(neon.attachment).not.toBe(neon.task);
});

test("ネオンモードでは表示変更時に波紋が出て自動で消える", async ({ page }) => {
  await page.getByTestId("toggle-theme").click();
  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");

  await page.getByTestId("tool-bar").getByTitle("子ノード追加").click();

  await expect(page.getByTestId("neon-wave")).toHaveCount(1);
  await expect(page.getByTestId("neon-wave-layer")).toBeVisible();
  await expect(page.locator(".neon-wave-layer")).toHaveCSS("pointer-events", "none");
  await expect(page.locator(".neon-space-lens")).toHaveCount(1);
  await expect(page.locator(".neon-space-grid")).toHaveCount(1);
  await expect(page.locator(".neon-space-grid-coarse")).toHaveCount(1);
  await expect(page.locator(".neon-space-outline")).toHaveCount(1);
  await expect(page.locator(".neon-space-secondary")).toHaveCount(1);
  await expect(page.locator(".neon-wave-ring")).toHaveCount(0);
  const initialWaveBounds = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="mind-map"]') as SVGSVGElement | null;
    const grid = document.querySelector(".neon-space-grid") as SVGGraphicsElement | null;
    const outline = document.querySelector(".neon-space-outline") as SVGGraphicsElement | null;
    const canvasBox = canvas?.viewBox.baseVal;
    const gridBox = grid?.getBBox();
    const outlineBox = outline?.getBBox();

    return {
      canvasWidth: canvasBox?.width ?? 0,
      canvasHeight: canvasBox?.height ?? 0,
      gridWidth: gridBox?.width ?? 0,
      gridHeight: gridBox?.height ?? 0,
      outlineWidth: outlineBox?.width ?? 0,
      outlineHeight: outlineBox?.height ?? 0,
    };
  });
  expect(initialWaveBounds.gridWidth).toBeGreaterThan(initialWaveBounds.canvasWidth);
  expect(initialWaveBounds.gridHeight).toBeGreaterThan(initialWaveBounds.canvasHeight);
  expect(initialWaveBounds.outlineWidth).toBeGreaterThan(initialWaveBounds.canvasWidth);
  expect(initialWaveBounds.outlineHeight).toBeGreaterThan(initialWaveBounds.canvasHeight);
  await expect(page.getByTestId("neon-wave")).toHaveCount(0, { timeout: 1600 });

  await page.locator('[data-node-id="research"] [data-testid="node-collapse-toggle"]').click();

  await expect(page.getByTestId("neon-wave")).toHaveCount(1);
  await expect(page.locator(".neon-space-grid")).toHaveCount(1);
  await expect(page.locator(".neon-space-grid-coarse")).toHaveCount(1);
  await expect(page.locator(".neon-wave-ring")).toHaveCount(0);
  const collapsedWaveBounds = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="mind-map"]') as SVGSVGElement | null;
    const grid = document.querySelector(".neon-space-grid") as SVGGraphicsElement | null;
    const canvasBox = canvas?.viewBox.baseVal;
    const gridBox = grid?.getBBox();

    return {
      canvasWidth: canvasBox?.width ?? 0,
      canvasHeight: canvasBox?.height ?? 0,
      gridWidth: gridBox?.width ?? 0,
      gridHeight: gridBox?.height ?? 0,
    };
  });
  expect(collapsedWaveBounds.gridWidth).toBeGreaterThan(collapsedWaveBounds.canvasWidth);
  expect(collapsedWaveBounds.gridHeight).toBeGreaterThan(collapsedWaveBounds.canvasHeight);
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);
  await expect(page.getByTestId("neon-wave")).toHaveCount(0, { timeout: 1600 });
});

test("ネオンモードではノードクリック地点を波源にした空間波紋が出る", async ({ page }) => {
  await page.getByTestId("toggle-theme").click();
  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");

  const node = page.locator('[data-node-id="research"]');
  const nodeBox = await node.boundingBox();
  expect(nodeBox).not.toBeNull();

  const clickPoint = {
    x: nodeBox!.x + nodeBox!.width * 0.62,
    y: nodeBox!.y + nodeBox!.height * 0.54,
  };
  const expectedWavePoint = await page.evaluate(({ x, y }) => {
    const svg = document.querySelector('[data-testid="mind-map"]') as SVGSVGElement | null;
    const viewportLayer = document.querySelector('[data-testid="viewport-layer"]') as SVGGElement | null;
    const screenCtm = viewportLayer?.getScreenCTM();
    if (!svg || !screenCtm) {
      return null;
    }

    const point = svg.createSVGPoint();
    point.x = x;
    point.y = y;
    const viewportPoint = point.matrixTransform(screenCtm.inverse());
    return { x: viewportPoint.x, y: viewportPoint.y };
  }, clickPoint);
  expect(expectedWavePoint).not.toBeNull();

  await page.mouse.click(clickPoint.x, clickPoint.y);

  await expect(page.locator(".neon-wave.click")).toHaveCount(1);
  await expect(page.locator(".neon-wave.click .neon-space-click-core")).toHaveCount(1);
  await expect(page.locator(".neon-wave-ring")).toHaveCount(0);
  await expect(node).toHaveClass(/selected/);

  const wavePoint = await page.locator(".neon-wave.click").evaluate((wave) => ({
    x: Number(wave.getAttribute("data-wave-x")),
    y: Number(wave.getAttribute("data-wave-y")),
  }));
  expect(Math.abs(wavePoint.x - expectedWavePoint!.x)).toBeLessThan(1);
  expect(Math.abs(wavePoint.y - expectedWavePoint!.y)).toBeLessThan(1);
  await expect(page.getByTestId("neon-wave")).toHaveCount(0, { timeout: 1600 });
});

test("ネオンモードでは選択ノードと配下ノードの外周と接続線に控えめな巡回発光線が出る", async ({ page }) => {
  await expect(page.getByTestId("neon-selection-orbit")).toHaveCount(0);
  await expect(page.getByTestId("neon-selection-edge")).toHaveCount(0);

  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
  await page.locator('[data-node-id="research"]').click();
  await expect(page.getByTestId("neon-selection-orbit")).toHaveCount(0);
  await expect(page.getByTestId("neon-selection-edge")).toHaveCount(0);

  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");

  await expect(page.getByTestId("neon-selection-orbit")).toHaveCount(3);
  await expect(page.getByTestId("neon-selection-edge-layer")).toBeVisible();
  await expect(page.locator(".neon-selection-edge-layer")).toHaveCSS("pointer-events", "none");
  await expect(page.getByTestId("neon-selection-edge")).toHaveCount(2);
  await expect(page.locator('[data-testid="neon-selection-edge"][data-edge-id="research-persona"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="neon-selection-edge"][data-edge-id="research-scene"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="neon-selection-edge"][data-edge-id="root-research"]')).toHaveCount(0);
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/selection-root/);
  await expect(page.locator('[data-node-id="persona"]')).toHaveClass(/selection-path/);
  await expect(page.locator('[data-node-id="scene"]')).toHaveClass(/selection-path/);
  await expect(page.locator('[data-node-id="persona"]')).toHaveAttribute("data-selection-depth", "1");
  await expect(page.locator('[data-node-id="output"] .neon-selection-orbit')).toHaveCount(0);

  await expect(page.locator('[data-node-id="research"] .neon-selection-runner')).toHaveCount(3);
  await expect(page.locator('[data-node-id="research"] .neon-selection-sparks')).toHaveCount(3);

  const orbitStyles = await page.locator('[data-node-id="research"] .neon-selection-runner').evaluateAll((runners) =>
    runners.map((runner) => {
      const styles = getComputedStyle(runner);
      return {
        animationDelay: styles.animationDelay,
        animationName: styles.animationName,
        animationDuration: styles.animationDuration,
        filter: styles.filter,
        glowDelay: styles.getPropertyValue("--selection-runner-glow-delay").trim(),
        glowDuration: styles.getPropertyValue("--selection-runner-glow-duration").trim(),
        phaseJitter: styles.getPropertyValue("--selection-phase-jitter").trim(),
        speedJitter: styles.getPropertyValue("--selection-speed-jitter").trim(),
        stroke: styles.stroke,
        strokeDasharray: styles.strokeDasharray,
        strokeWidth: styles.strokeWidth,
      };
    }),
  );
  expect(new Set(orbitStyles.map((styles) => styles.animationDuration)).size).toBeGreaterThan(1);
  expect(new Set(orbitStyles.map((styles) => styles.glowDelay)).size).toBe(3);
  expect(new Set(orbitStyles.map((styles) => styles.glowDuration)).size).toBe(3);
  expect(new Set(orbitStyles.map((styles) => styles.stroke)).size).toBe(1);
  for (const styles of orbitStyles) {
    expect(styles.animationName).toContain("neon-selection-runner");
    expect(styles.animationName).toContain("neon-selection-runner-glow");
    expect(styles.animationDuration.split(",").length).toBe(2);
    expect(styles.filter).toContain("255, 42, 118");
    expect(styles.filter).toContain("255, 0, 54");
    expect(styles.glowDelay).toMatch(/^-?\d+\.\d{2}s$/);
    expect(styles.glowDuration).toMatch(/^\d+\.\d{2}s$/);
    expect(styles.phaseJitter).toMatch(/^[01]\.\d{3}$/);
    expect(styles.speedJitter).toMatch(/^[01]\.\d{3}$/);
    expect(styles.stroke).toContain("255, 24, 82");
    expect(styles.strokeDasharray).not.toBe("none");
    expect(Number.parseFloat(styles.strokeWidth)).toBeLessThanOrEqual(1.7);
  }

  const sparkStyles = await page.locator('[data-node-id="research"] .neon-selection-sparks').evaluateAll((sparksList) =>
    sparksList.map((sparks) => {
      const styles = getComputedStyle(sparks);
      return {
        animationDelay: styles.animationDelay,
        animationName: styles.animationName,
        animationDuration: styles.animationDuration,
        filter: styles.filter,
        glowDelay: styles.getPropertyValue("--selection-spark-glow-delay").trim(),
        glowDuration: styles.getPropertyValue("--selection-spark-glow-duration").trim(),
        stroke: styles.stroke,
        strokeDasharray: styles.strokeDasharray,
      };
    }),
  );
  expect(new Set(sparkStyles.map((styles) => styles.animationDuration)).size).toBeGreaterThan(1);
  expect(new Set(sparkStyles.map((styles) => styles.glowDelay)).size).toBe(3);
  expect(new Set(sparkStyles.map((styles) => styles.glowDuration)).size).toBe(3);
  expect(new Set(sparkStyles.map((styles) => styles.stroke)).size).toBe(1);
  for (const styles of sparkStyles) {
    expect(styles.animationName).toContain("neon-selection-sparks");
    expect(styles.animationName).toContain("neon-selection-spark-glow");
    expect(styles.animationDuration.split(",").length).toBe(2);
    expect(styles.filter).toContain("255, 42, 118");
    expect(styles.filter).toContain("255, 0, 54");
    expect(styles.glowDelay).toMatch(/^-?\d+\.\d{2}s$/);
    expect(styles.glowDuration).toMatch(/^\d+\.\d{2}s$/);
    expect(styles.stroke).toContain("255, 24, 82");
    expect(styles.strokeDasharray).not.toBe("none");
  }

  await expect(page.locator('[data-node-id="research"] .neon-selection-orbit')).not.toHaveAttribute("data-motion-step", /.*/);
  await page.waitForTimeout(1800);
  const stableOrbitStyles = await page.locator('[data-node-id="research"] .neon-selection-runner').evaluateAll((runners) =>
    runners.map((runner) => {
      const styles = getComputedStyle(runner);
      return {
        animationDelay: styles.animationDelay,
        animationDuration: styles.animationDuration,
        glowDelay: styles.getPropertyValue("--selection-runner-glow-delay").trim(),
        glowDuration: styles.getPropertyValue("--selection-runner-glow-duration").trim(),
        phaseJitter: styles.getPropertyValue("--selection-phase-jitter").trim(),
        speedJitter: styles.getPropertyValue("--selection-speed-jitter").trim(),
      };
    }),
  );
  expect(stableOrbitStyles).toEqual(
    orbitStyles.map((styles) => ({
      animationDelay: styles.animationDelay,
      animationDuration: styles.animationDuration,
      glowDelay: styles.glowDelay,
      glowDuration: styles.glowDuration,
      phaseJitter: styles.phaseJitter,
      speedJitter: styles.speedJitter,
    })),
  );
  const stableSparkStyles = await page.locator('[data-node-id="research"] .neon-selection-sparks').evaluateAll((sparksList) =>
    sparksList.map((sparks) => {
      const styles = getComputedStyle(sparks);
      return {
        animationDelay: styles.animationDelay,
        animationDuration: styles.animationDuration,
        glowDelay: styles.getPropertyValue("--selection-spark-glow-delay").trim(),
        glowDuration: styles.getPropertyValue("--selection-spark-glow-duration").trim(),
      };
    }),
  );
  expect(stableSparkStyles).toEqual(
    sparkStyles.map((styles) => ({
      animationDelay: styles.animationDelay,
      animationDuration: styles.animationDuration,
      glowDelay: styles.glowDelay,
      glowDuration: styles.glowDuration,
    })),
  );

  const edgeGlowStyles = await page.locator('[data-testid="neon-selection-edge"][data-edge-id="research-persona"] .neon-selection-edge-glow').evaluate((edge) => {
    const styles = getComputedStyle(edge);
    return {
      animationName: styles.animationName,
      stroke: styles.stroke,
      strokeWidth: styles.strokeWidth,
    };
  });
  expect(edgeGlowStyles.animationName).toBe("neon-selection-edge-glow");
  expect(edgeGlowStyles.stroke).toContain("255, 79, 216");
  expect(Number.parseFloat(edgeGlowStyles.strokeWidth)).toBeGreaterThan(5);

  const edgeFlowStyles = await page.locator('[data-testid="neon-selection-edge"][data-edge-id="research-persona"] .neon-selection-edge-flow').evaluate((edge) => {
    const styles = getComputedStyle(edge);
    return {
      animationName: styles.animationName,
      stroke: styles.stroke,
      strokeDasharray: styles.strokeDasharray,
      strokeWidth: styles.strokeWidth,
    };
  });
  expect(edgeFlowStyles.animationName).toContain("neon-selection-edge-propagation");
  expect(edgeFlowStyles.animationName).toContain("neon-selection-edge-current");
  expect(edgeFlowStyles.stroke).toContain("230, 255, 255");
  expect(edgeFlowStyles.strokeDasharray).not.toBe("none");
  expect(Number.parseFloat(edgeFlowStyles.strokeWidth)).toBeGreaterThanOrEqual(2);

  const descendantOrbitOpacity = await page.locator('[data-node-id="persona"] .neon-selection-orbit').evaluate((orbit) => {
    return Number.parseFloat(getComputedStyle(orbit).opacity);
  });
  expect(descendantOrbitOpacity).toBeGreaterThanOrEqual(0.75);

  await page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]').click();
  await expect(page.locator('[data-node-id="persona"]')).toHaveClass(/completed/);
  await expect(page.getByTestId("neon-selection-orbit")).toHaveCount(3);

  const completedDescendantStyles = await page.locator('[data-node-id="persona"] > .node-shape').evaluate((shape) => {
    const styles = getComputedStyle(shape);
    return {
      fill: styles.fill,
      stroke: styles.stroke,
      filter: styles.filter,
    };
  });
  expect(completedDescendantStyles.fill).toContain("17, 25, 34");
  expect(completedDescendantStyles.stroke).toContain("92, 111, 122");
  expect(completedDescendantStyles.stroke).not.toContain("166, 255, 77");
  expect(completedDescendantStyles.filter).not.toContain("166, 255, 77");

  const completedRootOrbitStyles = await page.locator('[data-node-id="research"] .neon-selection-runner').first().evaluate((runner) => {
    const styles = getComputedStyle(runner);
    return {
      animationDuration: styles.animationDuration,
    };
  });
  expect(Number.parseFloat(completedRootOrbitStyles.animationDuration)).toBeGreaterThan(Number.parseFloat(orbitStyles[0].animationDuration) * 1.8);

  const completedOrbitStyles = await page.locator('[data-node-id="persona"] .neon-selection-runner').first().evaluate((runner) => {
    const styles = getComputedStyle(runner);
    return {
      stroke: styles.stroke,
      filter: styles.filter,
    };
  });
  expect(completedOrbitStyles.stroke).toContain("230, 255, 255");
  expect(completedOrbitStyles.stroke).not.toContain("255, 116, 28");
  expect(completedOrbitStyles.filter).toContain("40, 239, 255");

  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedMotionStyles = await page.locator('[data-node-id="research"] .neon-selection-runner').first().evaluate((runner) => {
    const styles = getComputedStyle(runner);
    return {
      animationDuration: styles.animationDuration,
      animationIterationCount: styles.animationIterationCount,
    };
  });
  expect(reducedMotionStyles.animationDuration).toMatch(/^(0\.01ms|1e-05s)$/);
  expect(reducedMotionStyles.animationIterationCount).toBe("1");

  const reducedSparkStyles = await page.locator('[data-node-id="research"] .neon-selection-sparks').first().evaluate((sparks) => {
    const styles = getComputedStyle(sparks);
    return {
      animationDuration: styles.animationDuration,
      animationIterationCount: styles.animationIterationCount,
    };
  });
  expect(reducedSparkStyles.animationDuration).toMatch(/^(0\.01ms|1e-05s)$/);
  expect(reducedSparkStyles.animationIterationCount).toBe("1");

  const reducedEdgeStyles = await page.locator('[data-testid="neon-selection-edge"][data-edge-id="research-persona"] .neon-selection-edge-flow').evaluate((edge) => {
    const styles = getComputedStyle(edge);
    return {
      animationDuration: styles.animationDuration,
      animationIterationCount: styles.animationIterationCount,
    };
  });
  expect(reducedEdgeStyles.animationDuration).toMatch(/^(0\.01ms|1e-05s)(, (0\.01ms|1e-05s))*$/);
  expect(reducedEdgeStyles.animationIterationCount).toContain("1");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator('[data-node-id="research"] [data-testid="node-collapse-toggle"]').click();
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);
  await expect(page.getByTestId("neon-selection-edge")).toHaveCount(0);
});

test("ネオン設定でライン色を変更し保存復元とリセットができる", async ({ page }) => {
  const setRange = async (testId: string, value: string) => {
    await page.getByTestId(testId).evaluate((input, rangeValue) => {
      const rangeInput = input as HTMLInputElement;
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      valueSetter?.call(rangeInput, rangeValue);
      rangeInput.dispatchEvent(new Event("input", { bubbles: true }));
      rangeInput.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  };
  const readStrokes = async () =>
    page.evaluate(() => {
      const strokeOf = (selector: string) => {
        const element = document.querySelector(selector);
        return element ? getComputedStyle(element).stroke : "";
      };

      return {
        nodeBorder: strokeOf(".map-node:not(.selected) .node-shape"),
        selectedNodeBorder: strokeOf('[data-node-id="research"].selected .node-shape'),
        edge: strokeOf(".edges path"),
        glow: strokeOf(".neon-selection-edge-glow"),
        flow: strokeOf(".neon-selection-edge-flow"),
        incompleteRunner: strokeOf('[data-node-id="research"] .neon-selection-runner'),
        completedRunner: strokeOf('[data-node-id="research"] .neon-selection-runner'),
        completedSparks: strokeOf('[data-node-id="research"] .neon-selection-sparks'),
      };
    });
  const readNeonEffectStyles = async () =>
    page.evaluate(() => {
      const styleOf = (selector: string) => {
        const element = document.querySelector(selector);
        const styles = element ? getComputedStyle(element) : null;
        return {
          filter: styles?.filter ?? "",
          opacity: styles?.opacity ?? "",
          stroke: styles?.stroke ?? "",
          animationDuration: styles?.animationDuration ?? "",
        };
      };

      return {
        nodeBorder: styleOf(".map-node:not(.selected) .node-shape"),
        selectedNodeBorder: styleOf('[data-node-id="research"].selected .node-shape'),
        edge: styleOf(".edges path"),
        glow: styleOf(".neon-selection-edge-glow"),
        flow: styleOf(".neon-selection-edge-flow"),
        incompleteRunner: styleOf('[data-node-id="research"] .neon-selection-runner'),
        completedRunner: styleOf('[data-node-id="research"] .neon-selection-runner'),
      };
    });

  await page.evaluate(() => {
    window.localStorage.setItem(
      "c-mind-map:neon-settings:v1",
      JSON.stringify({
        edgeColor: "#00aaee",
        selectionFlowColor: "#ee00aa",
        incompleteOrbitColor: "#aaee00",
        completedOrbitColor: "#ffeeaa",
      }),
    );
  });
  await page.reload();
  await expect(page.getByTestId("neon-settings-panel")).toBeVisible();
  await expect(
    page.evaluate(() => {
      const childNodeList = document.querySelector('[data-testid="child-node-list"]');
      const neonSettingsPanel = document.querySelector('[data-testid="neon-settings-panel"]');

      return Boolean(
        childNodeList &&
          neonSettingsPanel &&
          (childNodeList.compareDocumentPosition(neonSettingsPanel) & Node.DOCUMENT_POSITION_FOLLOWING),
      );
    }),
  ).resolves.toBe(true);
  await expect(page.getByTestId("toggle-neon-settings-panel")).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("toggle-neon-settings-panel").click();
  await expect(page.getByTestId("toggle-neon-settings-panel")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("neon-node-border-color")).toHaveValue("#28efff");
  await expect(page.getByTestId("neon-selected-node-border-color")).toHaveValue("#7ef7ff");
  await expect(page.getByTestId("neon-edge-color")).toHaveValue("#00aaee");
  await expect(page.getByTestId("neon-selection-flow-color")).toHaveValue("#ee00aa");
  await expect(page.getByTestId("neon-selection-glow-color")).toHaveValue("#ff4fd8");
  await expect(page.getByTestId("neon-incomplete-orbit-color")).toHaveValue("#aaee00");
  await expect(page.getByTestId("neon-completed-orbit-color")).toHaveValue("#ffeeaa");
  await expect(page.locator('[data-testid^="neon-color-preset-"]')).toHaveCount(84);
  await expect(page.getByTestId("neon-color-preset-nodeBorderColor-28efff")).toHaveAttribute("aria-label", "通常ノード枠をシアンに変更");
  await expect(page.getByTestId("neon-color-preset-selectedNodeBorderColor-7ef7ff")).toHaveAttribute("aria-label", "選択ノード枠をライトシアンに変更");
  await expect(page.getByTestId("neon-color-preset-edgeColor-28efff")).toHaveAttribute("aria-label", "ノード間ラインをシアンに変更");
  await expect(page.getByTestId("neon-color-preset-edgeColor-28efff")).toHaveAttribute("title", "ノード間ラインをシアンに変更");
  await expect(page.getByTestId("neon-edge-brightness")).toHaveValue("1");
  await expect(page.getByTestId("neon-edge-opacity")).toHaveValue("1");
  await expect(page.getByTestId("neon-incomplete-orbit-speed")).toHaveValue("1");
  await page.getByTestId("toggle-theme").click();
  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");
  const neonRangeStyles = await page.getByTestId("neon-edge-brightness").evaluate((input) => {
    const rangeStyles = getComputedStyle(input);

    return {
      height: rangeStyles.height,
      background: rangeStyles.backgroundColor,
      boxShadow: rangeStyles.boxShadow,
      trackHeight: rangeStyles.getPropertyValue("--settings-range-track-height").trim(),
      trackStart: rangeStyles.getPropertyValue("--settings-range-track-start").trim(),
      trackEnd: rangeStyles.getPropertyValue("--settings-range-track-end").trim(),
      trackGlow: rangeStyles.getPropertyValue("--settings-range-track-glow").trim(),
      thumbSize: rangeStyles.getPropertyValue("--settings-range-thumb-size").trim(),
      thumbEnd: rangeStyles.getPropertyValue("--settings-range-thumb-end").trim(),
      thumbGlow: rangeStyles.getPropertyValue("--settings-range-thumb-glow").trim(),
    };
  });
  expect(neonRangeStyles.height).toBe("16px");
  expect(neonRangeStyles.background).toBe("rgba(0, 0, 0, 0)");
  expect(neonRangeStyles.boxShadow).toBe("none");
  expect(neonRangeStyles.trackHeight).toBe("4px");
  expect(neonRangeStyles.trackStart).toContain("40, 239, 255");
  expect(neonRangeStyles.trackEnd).toContain("255, 79, 216");
  expect(neonRangeStyles.trackGlow).toContain("40, 239, 255");
  expect(neonRangeStyles.thumbSize).toBe("12px");
  expect(neonRangeStyles.thumbEnd).toBe("#28efff");
  expect(neonRangeStyles.thumbGlow).toContain("255, 79, 216");
  await waitForSharedState(page, (state) => state.selectedId === "root");
  await page.locator('[data-node-id="research"]').click();
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/selected/);
  await expect(page.locator(".neon-selection-edge-flow")).toHaveCount(2);
  await expect(page.locator('[data-node-id="research"] .neon-selection-runner')).toHaveCount(3);

  const defaultStrokes = await readStrokes();
  expect(defaultStrokes.nodeBorder).toContain("40, 239, 255");
  expect(defaultStrokes.selectedNodeBorder).toContain("126, 247, 255");
  expect(defaultStrokes.edge).toContain("0, 170, 238");
  expect(defaultStrokes.glow).toContain("255, 79, 216");
  expect(defaultStrokes.flow).toContain("238, 0, 170");
  expect(defaultStrokes.incompleteRunner).toContain("170, 238, 0");
  await page.getByTestId("reset-neon-settings").click();
  await expect(page.getByTestId("neon-node-border-color")).toHaveValue("#28efff");
  await expect(page.getByTestId("neon-selected-node-border-color")).toHaveValue("#7ef7ff");
  await expect(page.getByTestId("neon-edge-color")).toHaveValue("#28efff");
  await expect(page.getByTestId("neon-selection-glow-color")).toHaveValue("#ff4fd8");
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("c-mind-map:neon-settings:v1"))).toBeNull();

  const resetDefaultStrokes = await readStrokes();
  expect(resetDefaultStrokes.nodeBorder).toContain("40, 239, 255");
  expect(resetDefaultStrokes.selectedNodeBorder).toContain("126, 247, 255");
  expect(resetDefaultStrokes.edge).toContain("40, 239, 255");
  expect(resetDefaultStrokes.glow).toContain("255, 79, 216");
  expect(resetDefaultStrokes.flow).toContain("230, 255, 255");
  expect(resetDefaultStrokes.incompleteRunner).toContain("255, 24, 82");
  const defaultEffectStyles = await readNeonEffectStyles();

  await page.getByTestId("neon-color-preset-nodeBorderColor-66ffd1").click();
  await expect(page.getByTestId("neon-node-border-color")).toHaveValue("#66ffd1");
  await expect(page.getByTestId("neon-color-preset-nodeBorderColor-66ffd1")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("neon-color-preset-selectedNodeBorderColor-ffd35a").click();
  await expect(page.getByTestId("neon-selected-node-border-color")).toHaveValue("#ffd35a");
  await expect(page.getByTestId("neon-color-preset-selectedNodeBorderColor-ffd35a")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("neon-color-preset-edgeColor-a6ff4d").click();
  await expect(page.getByTestId("neon-edge-color")).toHaveValue("#a6ff4d");
  await expect(page.getByTestId("neon-color-preset-edgeColor-a6ff4d")).toHaveAttribute("aria-pressed", "true");
  await setRange("neon-edge-brightness", "1.35");
  await setRange("neon-edge-opacity", "0.55");
  await page.getByTestId("neon-color-preset-selectionFlowColor-2f7dff").click();
  await expect(page.getByTestId("neon-selection-flow-color")).toHaveValue("#2f7dff");
  await page.getByTestId("neon-color-preset-selectionGlowColor-8f5bff").click();
  await expect(page.getByTestId("neon-selection-glow-color")).toHaveValue("#8f5bff");
  await setRange("neon-selection-flow-brightness", "1.25");
  await setRange("neon-selection-flow-opacity", "0.65");
  await page.getByTestId("neon-color-preset-incompleteOrbitColor-ff7a1a").click();
  await expect(page.getByTestId("neon-incomplete-orbit-color")).toHaveValue("#ff7a1a");
  await setRange("neon-incomplete-orbit-brightness", "1.4");
  await setRange("neon-incomplete-orbit-opacity", "0.6");
  await setRange("neon-incomplete-orbit-speed", "1.8");

  const changedIncompleteStrokes = await readStrokes();
  expect(changedIncompleteStrokes.nodeBorder).toContain("102, 255, 209");
  expect(changedIncompleteStrokes.selectedNodeBorder).toContain("255, 211, 90");
  expect(changedIncompleteStrokes.edge).toContain("166, 255, 77");
  expect(changedIncompleteStrokes.edge).toContain("0.396");
  expect(changedIncompleteStrokes.glow).toContain("143, 91, 255");
  expect(changedIncompleteStrokes.flow).toContain("47, 125, 255");
  expect(changedIncompleteStrokes.flow).toContain("0.624");
  expect(changedIncompleteStrokes.incompleteRunner).toContain("255, 122, 26");
  expect(changedIncompleteStrokes.incompleteRunner).toContain("0.576");
  expect(changedIncompleteStrokes.edge).not.toBe(defaultStrokes.edge);
  expect(changedIncompleteStrokes.flow).not.toBe(defaultStrokes.flow);
  expect(changedIncompleteStrokes.incompleteRunner).not.toBe(defaultStrokes.incompleteRunner);
  const changedIncompleteEffectStyles = await readNeonEffectStyles();
  expect(changedIncompleteEffectStyles.edge.filter).toContain("brightness(1.35)");
  expect(Number.parseFloat(changedIncompleteEffectStyles.edge.opacity)).toBeLessThan(Number.parseFloat(defaultEffectStyles.edge.opacity));
  expect(changedIncompleteEffectStyles.flow.filter).toContain("brightness(1.25)");
  expect(Number.parseFloat(changedIncompleteEffectStyles.flow.opacity)).toBeLessThan(Number.parseFloat(defaultEffectStyles.flow.opacity));
  expect(changedIncompleteEffectStyles.incompleteRunner.filter).not.toBe(defaultEffectStyles.incompleteRunner.filter);
  expect(Number.parseFloat(changedIncompleteEffectStyles.incompleteRunner.animationDuration)).toBeLessThan(
    Number.parseFloat(defaultEffectStyles.incompleteRunner.animationDuration),
  );

  await page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]').click();
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/completed/);
  const defaultCompletedStrokes = await readStrokes();
  expect(defaultCompletedStrokes.completedRunner).toContain("230, 255, 255");
  const defaultCompletedEffectStyles = await readNeonEffectStyles();

  await page.getByTestId("neon-color-preset-completedOrbitColor-8f5bff").click();
  await expect(page.getByTestId("neon-completed-orbit-color")).toHaveValue("#8f5bff");
  await setRange("neon-completed-orbit-brightness", "1.3");
  await setRange("neon-completed-orbit-opacity", "0.7");
  await setRange("neon-completed-orbit-speed", "1.6");
  const changedCompletedStrokes = await readStrokes();
  expect(changedCompletedStrokes.completedRunner).toContain("143, 91, 255");
  expect(changedCompletedStrokes.completedRunner).toContain("0.66");
  expect(changedCompletedStrokes.completedSparks).toContain("143, 91, 255");
  expect(changedCompletedStrokes.completedRunner).not.toBe(defaultCompletedStrokes.completedRunner);
  const changedCompletedEffectStyles = await readNeonEffectStyles();
  expect(changedCompletedEffectStyles.completedRunner.filter).not.toBe(defaultCompletedEffectStyles.completedRunner.filter);
  expect(Number.parseFloat(changedCompletedEffectStyles.completedRunner.animationDuration)).toBeLessThan(
    Number.parseFloat(defaultCompletedEffectStyles.completedRunner.animationDuration),
  );

  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.localStorage.getItem("c-mind-map:neon-settings:v1") ?? "{}")),
    )
    .toEqual({
      nodeBorderColor: "#66ffd1",
      selectedNodeBorderColor: "#ffd35a",
      edgeColor: "#a6ff4d",
      edgeBrightness: 1.35,
      edgeOpacity: 0.55,
      selectionFlowColor: "#2f7dff",
      selectionGlowColor: "#8f5bff",
      selectionFlowBrightness: 1.25,
      selectionFlowOpacity: 0.65,
      incompleteOrbitColor: "#ff7a1a",
      incompleteOrbitBrightness: 1.4,
      incompleteOrbitOpacity: 0.6,
      incompleteOrbitSpeed: 1.8,
      completedOrbitColor: "#8f5bff",
      completedOrbitBrightness: 1.3,
      completedOrbitOpacity: 0.7,
      completedOrbitSpeed: 1.6,
    });
  await waitForStateSaved(page);

  await page.reload();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");
  await page.getByTestId("toggle-neon-settings-panel").click();
  await expect(page.getByTestId("neon-node-border-color")).toHaveValue("#66ffd1");
  await expect(page.getByTestId("neon-selected-node-border-color")).toHaveValue("#ffd35a");
  await expect(page.getByTestId("neon-edge-color")).toHaveValue("#a6ff4d");
  await expect(page.getByTestId("neon-selection-flow-color")).toHaveValue("#2f7dff");
  await expect(page.getByTestId("neon-selection-glow-color")).toHaveValue("#8f5bff");
  await expect(page.getByTestId("neon-incomplete-orbit-color")).toHaveValue("#ff7a1a");
  await expect(page.getByTestId("neon-completed-orbit-color")).toHaveValue("#8f5bff");
  await expect(page.getByTestId("neon-edge-brightness")).toHaveValue("1.35");
  await expect(page.getByTestId("neon-edge-opacity")).toHaveValue("0.55");
  await expect(page.getByTestId("neon-selection-flow-brightness")).toHaveValue("1.25");
  await expect(page.getByTestId("neon-selection-flow-opacity")).toHaveValue("0.65");
  await expect(page.getByTestId("neon-incomplete-orbit-brightness")).toHaveValue("1.4");
  await expect(page.getByTestId("neon-incomplete-orbit-opacity")).toHaveValue("0.6");
  await expect(page.getByTestId("neon-incomplete-orbit-speed")).toHaveValue("1.8");
  await expect(page.getByTestId("neon-completed-orbit-brightness")).toHaveValue("1.3");
  await expect(page.getByTestId("neon-completed-orbit-opacity")).toHaveValue("0.7");
  await expect(page.getByTestId("neon-completed-orbit-speed")).toHaveValue("1.6");
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/completed/);

  const restoredStrokes = await readStrokes();
  expect(restoredStrokes.nodeBorder).toContain("102, 255, 209");
  expect(restoredStrokes.selectedNodeBorder).toContain("255, 211, 90");
  expect(restoredStrokes.edge).toContain("166, 255, 77");
  expect(restoredStrokes.edge).toContain("0.396");
  expect(restoredStrokes.glow).toContain("143, 91, 255");
  expect(restoredStrokes.flow).toContain("47, 125, 255");
  expect(restoredStrokes.completedRunner).toContain("143, 91, 255");
  const restoredEffectStyles = await readNeonEffectStyles();
  expect(restoredEffectStyles.completedRunner.filter).not.toBe(defaultCompletedEffectStyles.completedRunner.filter);

  await page.getByTestId("reset-neon-settings").click();
  await expect(page.getByTestId("neon-node-border-color")).toHaveValue("#28efff");
  await expect(page.getByTestId("neon-selected-node-border-color")).toHaveValue("#7ef7ff");
  await expect(page.getByTestId("neon-edge-color")).toHaveValue("#28efff");
  await expect(page.getByTestId("neon-selection-flow-color")).toHaveValue("#e6ffff");
  await expect(page.getByTestId("neon-selection-glow-color")).toHaveValue("#ff4fd8");
  await expect(page.getByTestId("neon-incomplete-orbit-color")).toHaveValue("#ff1852");
  await expect(page.getByTestId("neon-completed-orbit-color")).toHaveValue("#e6ffff");
  await expect(page.getByTestId("neon-edge-brightness")).toHaveValue("1");
  await expect(page.getByTestId("neon-edge-opacity")).toHaveValue("1");
  await expect(page.getByTestId("neon-selection-flow-brightness")).toHaveValue("1");
  await expect(page.getByTestId("neon-selection-flow-opacity")).toHaveValue("1");
  await expect(page.getByTestId("neon-incomplete-orbit-brightness")).toHaveValue("1");
  await expect(page.getByTestId("neon-incomplete-orbit-opacity")).toHaveValue("1");
  await expect(page.getByTestId("neon-incomplete-orbit-speed")).toHaveValue("1");
  await expect(page.getByTestId("neon-completed-orbit-brightness")).toHaveValue("1");
  await expect(page.getByTestId("neon-completed-orbit-opacity")).toHaveValue("1");
  await expect(page.getByTestId("neon-completed-orbit-speed")).toHaveValue("1");
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("c-mind-map:neon-settings:v1"))).toBeNull();

  const resetStrokes = await readStrokes();
  expect(resetStrokes.nodeBorder).toContain("40, 239, 255");
  expect(resetStrokes.selectedNodeBorder).toContain("126, 247, 255");
  expect(resetStrokes.edge).toContain("40, 239, 255");
  expect(resetStrokes.glow).toContain("255, 79, 216");
  expect(resetStrokes.flow).toContain("230, 255, 255");
  expect(resetStrokes.completedRunner).toContain("230, 255, 255");
  expect(resetStrokes.nodeBorder).not.toBe(restoredStrokes.nodeBorder);
  expect(resetStrokes.selectedNodeBorder).not.toBe(restoredStrokes.selectedNodeBorder);
  expect(resetStrokes.edge).not.toBe(restoredStrokes.edge);
  expect(resetStrokes.glow).not.toBe(restoredStrokes.glow);
  expect(resetStrokes.flow).not.toBe(restoredStrokes.flow);
  expect(resetStrokes.completedRunner).not.toBe(restoredStrokes.completedRunner);
});

test("ネオンモードでは親ノード完了時に配下エッジへ伝播パルスが走る", async ({ page }) => {
  await page.getByTestId("toggle-theme").click();
  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");

  await page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]').click();

  await expect(page.getByTestId("neon-completion-pulse-layer")).toBeVisible();
  await expect(page.locator(".neon-completion-pulse-layer")).toHaveCSS("pointer-events", "none");
  await expect(page.getByTestId("neon-completion-pulse")).toHaveCount(2);
  await expect(page.locator('[data-testid="neon-completion-pulse"][data-edge-id="research-persona"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="neon-completion-pulse"][data-edge-id="research-scene"]')).toHaveCount(1);
  await expect(page.locator(".neon-completion-pulse-core")).toHaveCount(2);
  await expect(page.locator(".neon-completion-pulse-trail")).toHaveCount(2);
  await expect(page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]')).toHaveAttribute("data-completed", "true");
  await expect(page.locator('[data-node-id="persona"] [data-testid="node-task-toggle"]')).toHaveAttribute("data-completed", "true");
  await expect(page.locator('[data-node-id="scene"] [data-testid="node-task-toggle"]')).toHaveAttribute("data-completed", "true");
  const completedNodeStyles = await page.locator('[data-node-id="persona"] > .node-shape').evaluate((shape) => {
    const styles = getComputedStyle(shape);
    return {
      fill: styles.fill,
      filter: styles.filter,
      stroke: styles.stroke,
      strokeWidth: styles.strokeWidth,
    };
  });
  expect(completedNodeStyles.fill).toContain("17, 25, 34");
  expect(completedNodeStyles.stroke).toContain("92, 111, 122");
  expect(completedNodeStyles.stroke).not.toContain("166, 255, 77");
  expect(completedNodeStyles.filter).not.toContain("166, 255, 77");
  expect(completedNodeStyles.strokeWidth).toBe("1.2px");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await expect(page.getByTestId("neon-completion-pulse")).toHaveCount(0, { timeout: 1800 });

  await page.locator('[data-node-id="research"]').click();
  const selectedCompletedNodeStyles = await page.locator('[data-node-id="research"] > .node-shape').evaluate((shape) => {
    const styles = getComputedStyle(shape);
    return {
      stroke: styles.stroke,
      strokeWidth: styles.strokeWidth,
    };
  });
  expect(selectedCompletedNodeStyles.stroke).toContain("126, 247, 255");
  expect(selectedCompletedNodeStyles.strokeWidth).toBe("2.4px");
});

test("ツリー表示では添付バッジが左下にあり詳細テキストが右側から続く", async ({ page }) => {
  const attachmentNode = page.locator('[data-node-id="attachment-samples"]');
  await attachmentNode.click();
  await page.getByTestId("property-name").fill("紐づきファイルサンプルの長い名称確認");
  await page.getByTestId("property-detail").fill("説明書きが長い場合でも添付バッジの右側から省略される確認");

  const textFit = await page.evaluate(() => {
    const node = document.querySelector('[data-node-id="attachment-samples"]');
    const shape = node?.querySelector(".node-shape")?.getBoundingClientRect();
    const label = node?.querySelector(".node-label")?.getBoundingClientRect();
    const detail = node?.querySelector(".node-detail")?.getBoundingClientRect();
    const attachment = node?.querySelector(".attachment-badge")?.getBoundingClientRect();
    const readVisibleText = (element: Element | null | undefined) =>
      Array.from(element?.childNodes ?? [])
        .filter((childNode) => childNode.nodeType === Node.TEXT_NODE)
        .map((childNode) => childNode.textContent ?? "")
        .join("")
        .trim();
    const labelText = readVisibleText(node?.querySelector(".node-label"));
    const detailText = readVisibleText(node?.querySelector(".node-detail"));

    const overlaps = (first: DOMRect, second: DOMRect) =>
      !(first.right <= second.left || second.right <= first.left || first.bottom <= second.top || second.bottom <= first.top);

    return {
      found: Boolean(node && label && detail && attachment),
      labelText,
      detailText,
      attachmentInsideShape: Boolean(
        shape &&
          attachment &&
          attachment.left >= shape.left &&
          attachment.bottom <= shape.bottom &&
          attachment.left - shape.left <= 8 &&
          shape.bottom - attachment.bottom <= 8,
      ),
      detailAfterAttachment: Boolean(detail && attachment && detail.left >= attachment.right + 1),
      labelOverlapsAttachment: Boolean(label && attachment && overlaps(label, attachment)),
      detailOverlapsAttachment: Boolean(detail && attachment && overlaps(detail, attachment)),
    };
  });

  expect(textFit).toEqual(
    expect.objectContaining({
      found: true,
      attachmentInsideShape: true,
      detailAfterAttachment: true,
      labelOverlapsAttachment: false,
      detailOverlapsAttachment: false,
    }),
  );
  expect(textFit.labelText).toContain("...");
  expect(textFit.detailText).toContain("...");

  await page.screenshot({ path: "output/playwright/tree-node-text-overlap.png", fullPage: true });
});

test("プロパティ入力上限とツリー表示の最小表示幅を保つ", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();

  const nameInput = page.getByTestId("property-name");
  const detailInput = page.getByTestId("property-detail");
  await expect(nameInput).toHaveAttribute("maxlength", "20");
  await expect(detailInput).toHaveAttribute("maxlength", "100");

  const longName = "あいうえおかきくけこさしすせそたちつてとなに";
  const longDetail = "説明".repeat(60);
  await nameInput.fill(longName);
  await detailInput.fill(longDetail);

  await expect(nameInput).toHaveValue("あいうえおかきくけこさしすせそたちつてと");
  await expect(detailInput).toHaveValue("説明".repeat(50));

  const propertyMetrics = await detailInput.evaluate((textarea) => {
    const styles = getComputedStyle(textarea);
    const lineHeight = parseFloat(styles.lineHeight);
    const paddingY = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const borderY = parseFloat(styles.borderTopWidth) + parseFloat(styles.borderBottomWidth);
    return {
      height: textarea.getBoundingClientRect().height,
      threeLineHeight: lineHeight * 3 + paddingY + borderY,
    };
  });
  expect(propertyMetrics.height).toBeGreaterThanOrEqual(propertyMetrics.threeLineHeight - 1);

  const treeMetrics = await page.locator('[data-node-id="research"]').evaluate((node) => {
    const shapeElement = node.querySelector(".node-shape") as SVGGraphicsElement | null;
    const shape = shapeElement?.getBoundingClientRect();
    const label = node.querySelector(".node-label")?.getBoundingClientRect();
    const detail = node.querySelector(".node-detail")?.getBoundingClientRect();
    const rightGuard = node.querySelector(".collapse-badge")?.getBoundingClientRect();
    const shapeWidth = Number(shapeElement?.getAttribute("width") ?? 0);
    const shapeHeight = Number(shapeElement?.getAttribute("height") ?? 0);
    const scale = shape && shapeWidth > 0 ? shape.width / shapeWidth : 1;
    return {
      shapeWidth,
      shapeHeight,
      textSlotWidth: label ? ((rightGuard?.left ?? shape?.right ?? label.right) - label.left) / scale : 0,
      detailHeight: detail ? detail.height / scale : 0,
    };
  });
  const researchLabelText = await page.evaluate(visibleSvgText, '[data-node-id="research"] .node-label');
  const researchDetailText = await page.evaluate(visibleSvgText, '[data-node-id="research"] .node-detail');

  expect(treeMetrics.shapeWidth).toBeGreaterThanOrEqual(216);
  expect(treeMetrics.shapeHeight).toBeGreaterThanOrEqual(44);
  expect(treeMetrics.textSlotWidth).toBeGreaterThanOrEqual(150);
  expect(treeMetrics.detailHeight).toBeGreaterThan(8);
  expect(researchLabelText.startsWith("あいうえおかきくけこ")).toBe(true);
  expect(researchLabelText).toContain("...");
  expect(researchDetailText.length).toBeGreaterThan(0);

  await page.locator('[data-node-id="attachment-samples"]').click();
  await page.getByTestId("property-name").fill(longName);
  await page.getByTestId("property-detail").fill(longDetail);

  const attachmentMetrics = await page.locator('[data-node-id="attachment-samples"]').evaluate((node) => {
    const shapeElement = node.querySelector(".node-shape") as SVGGraphicsElement | null;
    const shape = shapeElement?.getBoundingClientRect();
    const label = node.querySelector(".node-label")?.getBoundingClientRect();
    const rightGuard = node.querySelector(".collapse-badge")?.getBoundingClientRect();
    const shapeWidth = Number(shapeElement?.getAttribute("width") ?? 0);
    const scale = shape && shapeWidth > 0 ? shape.width / shapeWidth : 1;
    return {
      textSlotWidth: label ? ((rightGuard?.left ?? shape?.right ?? label.right) - label.left) / scale : 0,
    };
  });
  const attachmentLabelText = await page.evaluate(visibleSvgText, '[data-node-id="attachment-samples"] .node-label');

  expect(attachmentMetrics.textSlotWidth).toBeGreaterThanOrEqual(150);
  expect(attachmentLabelText.startsWith("あいうえおかきくけこ")).toBe(true);
  expect(attachmentLabelText).toContain("...");
});

test("配下ノード一覧の行クリックで該当ノードへ選択が移る", async ({ page }) => {
  const childRow = page
    .getByTestId("child-node-list")
    .locator('[data-testid="child-node-row"][data-child-node-id="research"]');

  await expect(childRow).toContainText("調査");
  await childRow.click();

  await expect(page.getByTestId("property-name")).toHaveValue("調査");
  await expect(page.getByText("選択: 調査")).toBeVisible();
  await expect(page.locator('.map-node[data-node-id="research"]')).toHaveClass(/selected/);
  await expect(page.locator('[data-outline-node-id="research"]')).toHaveClass(/selected/);
  await expect(page.getByTestId("child-node-list").locator('[data-testid="child-node-row"]')).toHaveCount(2);
});

test("折りたたみ中の親の配下ノード一覧から子ノードへ移動するとキャンバスにも表示される", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();
  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await page.getByTestId("context-toggle-collapse").click();

  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);

  const childRow = page
    .getByTestId("child-node-list")
    .locator('[data-testid="child-node-row"][data-child-node-id="persona"]');

  await expect(childRow).toContainText("利用者像");
  await childRow.click();

  await expect(page.locator('.map-node[data-node-id="research"]')).not.toHaveClass(/collapsed/);
  await expect(page.locator('.map-node[data-node-id="persona"]')).toHaveCount(1);
  await expect(page.locator('.map-node[data-node-id="persona"]')).toHaveClass(/selected/);
  await expect(page.locator('[data-outline-node-id="persona"]')).toHaveClass(/selected/);
  await expect(page.getByTestId("property-name")).toHaveValue("利用者像");
  await expect(page.getByText("選択: 利用者像")).toBeVisible();
});

test("初期サンプルマップに紐づきファイル付きノードが表示される", async ({ page }) => {
  await page.locator('[data-node-id="attachment-samples"]').click();

  await expect(page.getByText("選択: 紐づきファイルサンプル")).toBeVisible();
  await expect(page.getByTestId("attached-file-row")).toHaveCount(8);
  await expect(page.getByTestId("attached-file-list")).toContainText("添付サンプル.md");
  await expect(page.getByTestId("attached-file-list")).toContainText("添付サンプル.txt");
  await expect(page.getByTestId("attached-file-list")).toContainText("添付サンプル.xlsx");
  await expect(page.getByTestId("attached-file-list")).toContainText("添付サンプル.bin");
  await expect(page.getByTestId("attached-file-list")).toContainText("仕様確認URL");
  await expect(page.getByTestId("attached-file-list")).toContainText("関連資料フォルダー");
  await expect(page.locator('[data-file-path="サンプル/添付サンプル.xlsx"]')).toContainText("ファイル");
  await expect(page.locator('[data-file-path="https://example.com/specification"]')).toContainText("URL");
  await expect(page.locator('[data-file-path="サンプル/関連資料"]')).toContainText("フォルダー");
});

test("共有SQLiteストア経由で別画面の編集状態がリアルタイム反映される", async ({ page, context }) => {
  const secondPage = await context.newPage();
  await secondPage.goto("/");

  await expect(page.getByTestId("status-bar")).toContainText("Nodes: 28");
  await expect(secondPage.getByTestId("status-bar")).toContainText("Nodes: 28");
  await expect(page.getByTestId("status-bar")).toContainText(/DB: (connected|saved|synced)/);
  await expect(secondPage.getByTestId("status-bar")).toContainText(/DB: (connected|saved|synced)/);
  await waitForSharedStateStable(page, (state) => !findNodeInState(state.maps[0].root, "custom-1"));

  await page.getByTestId("tool-bar").getByTitle("子ノード追加").click();

  await expect(page.getByTestId("status-bar")).toContainText("Nodes: 29");
  await waitForSharedState(page, (state) => Boolean(findNodeInState(state.maps[0].root, "custom-1")));
  await expect(secondPage.getByTestId("status-bar")).toContainText("Nodes: 29");
  await expect(secondPage.locator('[data-outline-node-id="custom-1"]')).toContainText("新規ノード 1");

  await secondPage.close();
});

test("右下ツリー表示では親と配下の第一ノードが水平に並ぶ", async ({ page }) => {
  const rootBox = await page.locator('[data-node-id="root"]').boundingBox();
  const researchBox = await page.locator('[data-node-id="research"]').boundingBox();
  const personaBox = await page.locator('[data-node-id="persona"]').boundingBox();
  const sceneBox = await page.locator('[data-node-id="scene"]').boundingBox();

  expect(rootBox).not.toBeNull();
  expect(researchBox).not.toBeNull();
  expect(personaBox).not.toBeNull();
  expect(sceneBox).not.toBeNull();
  expect(Math.abs(researchBox!.y - rootBox!.y)).toBeLessThan(1);
  expect(Math.abs(personaBox!.y - researchBox!.y)).toBeLessThan(1);
  const horizontalGap = researchBox!.x - (rootBox!.x + rootBox!.width);
  expect(horizontalGap).toBeGreaterThanOrEqual(20);
  expect(horizontalGap).toBeLessThanOrEqual(40);
  expect(sceneBox!.y).toBeGreaterThan(personaBox!.y);
});

test("右下ツリー表示ではエッジが親子ノードの外枠につながる", async ({ page }) => {
  const rootTransform = await page.locator('[data-node-id="root"]').getAttribute("transform");
  const researchTransform = await page.locator('[data-node-id="research"]').getAttribute("transform");
  const rootShape = page.locator('[data-node-id="root"] .node-shape');
  const researchShape = page.locator('[data-node-id="research"] .node-shape');
  const edgePath = await page.locator('.edges path[data-edge-id="root-shared-tree"]').getAttribute("d");

  expect(rootTransform).not.toBeNull();
  expect(researchTransform).not.toBeNull();
  expect(edgePath).not.toBeNull();

  const rootMatch = rootTransform!.match(/translate\(([-\d.]+),\s*([-\d.]+)\)/);
  const researchMatch = researchTransform!.match(/translate\(([-\d.]+),\s*([-\d.]+)\)/);
  const horizontalSegments = Array.from(edgePath!.matchAll(/M ([-\d.]+) ([-\d.]+) H ([-\d.]+)/g));
  const verticalSegment = edgePath!.match(/M ([-\d.]+) ([-\d.]+) V ([-\d.]+)/);

  expect(rootMatch).not.toBeNull();
  expect(researchMatch).not.toBeNull();
  expect(horizontalSegments.length).toBeGreaterThan(1);
  expect(verticalSegment).not.toBeNull();

  const rootWidth = Number(await rootShape.getAttribute("width"));
  const rootHeight = Number(await rootShape.getAttribute("height"));
  const researchHeight = Number(await researchShape.getAttribute("height"));
  const rootRightX = Number(rootMatch![1]) + rootWidth;
  const rootCenterY = Number(rootMatch![2]) + rootHeight / 2;
  const researchLeftX = Number(researchMatch![1]);
  const researchCenterY = Number(researchMatch![2]) + researchHeight / 2;

  expect(Number(horizontalSegments[0][1])).toBeCloseTo(rootRightX, 5);
  expect(Number(horizontalSegments[0][2])).toBeCloseTo(rootCenterY, 5);
  expect(Number(verticalSegment![1])).toBeCloseTo(Number(horizontalSegments[0][3]), 5);

  const researchBranch = horizontalSegments.find(
    (segment) => Math.abs(Number(segment[2]) - researchCenterY) < 0.00001 && Math.abs(Number(segment[3]) - researchLeftX) < 0.00001,
  );
  expect(researchBranch).toBeDefined();
});

test("右下ツリー表示では多数の子ノードの通常接続線を共有幹線に集約する", async ({ page }) => {
  for (let index = 0; index < 5; index += 1) {
    await page.locator('[data-node-id="root"]').click();
    await page.getByTestId("tool-bar").getByTitle("子ノード追加").click();
  }

  const rootSharedEdge = page.locator('.edges path[data-edge-id="root-shared-tree"]');
  await expect(rootSharedEdge).toHaveCount(1);
  await expect(rootSharedEdge).toHaveAttribute("data-edge-kind", "shared-tree");
  await expect(rootSharedEdge).toHaveClass(/edge-shared-tree/);

  const sharedPath = await rootSharedEdge.getAttribute("d");
  expect(sharedPath).not.toBeNull();
  expect((sharedPath!.match(/\bV\b/g) ?? [])).toHaveLength(1);
  expect((sharedPath!.match(/\bM\b/g) ?? []).length).toBeGreaterThan(5);

  await page.getByTestId("layout-radial").click();
  await expect(page.locator('.edges path[data-edge-kind="radial"]').first()).toHaveAttribute("d", / C /);
});

test("右下ツリー表示ではルートノードがグリッド角に合う", async ({ page }) => {
  const rootTransform = await page.locator('[data-node-id="root"]').getAttribute("transform");
  const match = rootTransform?.match(/translate\(([-\d.]+),\s*([-\d.]+)\)/);

  expect(match).not.toBeNull();
  const rootX = Number(match![1]);
  const rootY = Number(match![2]);

  expect(rootX % 20).toBe(0);
  expect(rootY % 20).toBe(0);
});

test("ツリー初期表示ではルートノードがキャンバス左上に余白付きで表示される", async ({ page }) => {
  const canvasBox = await page.getByTestId("canvas-frame").boundingBox();
  const rootBox = await page.locator('[data-node-id="root"]').boundingBox();

  expect(canvasBox).not.toBeNull();
  expect(rootBox).not.toBeNull();

  const leftGap = rootBox!.x - canvasBox!.x;
  const topGap = rootBox!.y - canvasBox!.y;

  expect(leftGap).toBeGreaterThanOrEqual(20);
  expect(leftGap).toBeLessThanOrEqual(90);
  expect(topGap).toBeGreaterThanOrEqual(20);
  expect(topGap).toBeLessThanOrEqual(90);
});

test("ルートノード単位でタブを追加して独立管理できる", async ({ page }) => {
  await expect(page.getByTestId("root-tab")).toHaveCount(1);
  await page.getByTestId("add-root-tab").click();

  await expect(page.getByTestId("root-tab")).toHaveCount(2);
  await expect(page.getByTestId("status-bar")).toContainText("Nodes: 1");
  await expect(page.locator('[data-node-id="root-2"]')).toHaveCount(1);
  await expect(page.getByText("選択: 新しい構想 2")).toBeVisible();
  await waitForSharedState(page, (state) => state.activeMapId === "map-2" && state.maps.length === 2);

  await page.locator('[data-node-id="root-2"]').click({ button: "right" });
  await page.getByTestId("context-add-child").click();
  await waitForSharedState(page, (state) => {
    const root2 = state.maps.find((mindMap: any) => mindMap.id === "map-2")?.root;
    return root2?.children?.length === 1;
  });
  await expect(page.locator(".map-node")).toHaveCount(2);
  await expect(page.getByTestId("status-bar")).toContainText("Nodes: 2");

  await page.locator('[data-map-id="map-1"]').click();
  await expect(page.locator(".map-node")).toHaveCount(28);
  await expect(page.locator('[data-node-id="root"]')).toHaveCount(1);

  await page.locator('[data-map-id="map-2"]').click();
  await expect(page.locator(".map-node")).toHaveCount(2);
  await expect(page.locator('[data-node-id="root-2"]')).toHaveCount(1);
});

test("ルートタブは右クリックメニューから名称変更できる", async ({ page }) => {
  page.on("dialog", async (dialog) => {
    expect(dialog.type()).toBe("prompt");
    await dialog.accept("運用タスク");
  });

  await page.getByTestId("root-tab").first().click({ button: "right" });
  await expect(page.getByTestId("root-tab-context-menu")).toBeVisible();
  await page.getByTestId("root-tab-rename").click();

  await waitForSharedState(page, (state) => state.maps[0].root.label === "運用タスク");
  await expect(page.getByTestId("root-tab").first()).toContainText("運用タスク");
  await expect(page.getByText("選択: 運用タスク")).toBeVisible();
  await expect(page.locator('[data-node-id="root"] .node-label')).toContainText("運用タスク");

  await waitForStateSaved(page);
  await page.reload();

  await expect(page.getByTestId("root-tab").first()).toContainText("運用タスク");
  await expect(page.getByText("選択: 運用タスク")).toBeVisible();
});

test("ルートタブはバツボタンと右クリックメニューから閉じられる", async ({ page }) => {
  await page.getByTestId("add-root-tab").click();
  await page.getByTestId("add-root-tab").click();

  await expect(page.getByTestId("root-tab")).toHaveCount(3);
  await expect(page.locator('[data-node-id="root-3"]')).toHaveCount(1);

  await page.getByTestId("root-tab-close").nth(2).click();

  await expect(page.getByTestId("root-tab")).toHaveCount(2);
  await expect(page.locator('[data-node-id="root-3"]')).toHaveCount(0);
  await expect(page.locator('[data-node-id="root-2"]')).toHaveCount(1);

  await page.getByTestId("root-tab").first().click({ button: "right" });
  await expect(page.getByTestId("root-tab-context-menu")).toBeVisible();
  await page.getByTestId("root-tab-close-menu").click();

  await expect(page.getByTestId("root-tab")).toHaveCount(1);
  await expect(page.locator('[data-node-id="root-2"]')).toHaveCount(1);

  await page.getByTestId("root-tab").first().click({ button: "right" });
  await expect(page.getByTestId("root-tab-close-menu")).toBeDisabled();
});

test("閉じたルートタブはアーカイブ管理から復元または完全削除できる", async ({ page }) => {
  await page.getByTestId("add-root-tab").click();
  await expect(page.getByTestId("root-tab")).toHaveCount(2);

  await page.getByTestId("root-tab-close").nth(1).click();
  await expect(page.getByTestId("root-tab")).toHaveCount(1);
  await expect(page.locator('[data-node-id="root-2"]')).toHaveCount(0);

  await page.getByTestId("open-archive-manager").click();
  await expect(page.getByTestId("archive-manager-modal")).toBeVisible();
  await expect(page.getByTestId("archive-manager-row")).toHaveCount(1);
  await expect(page.getByTestId("archive-manager-row")).toContainText("新しい構想 2");

  await page.getByTestId("archive-manager-restore").click();
  await expect(page.getByTestId("archive-manager-modal")).toHaveCount(0);
  await expect(page.getByTestId("root-tab")).toHaveCount(2);
  await expect(page.locator('[data-node-id="root-2"]')).toHaveCount(1);

  await page.getByTestId("root-tab-close").nth(1).click();
  await page.getByTestId("open-archive-manager").click();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toBe("新しい構想 2 を完全に削除しますか？");
    await dialog.accept();
  });
  await page.getByTestId("archive-manager-delete").click();
  await expect(page.getByTestId("archive-manager-row")).toHaveCount(0);
  await expect(page.getByTestId("archive-manager-empty")).toBeVisible();
  await waitForSharedState(page, (state) => state.archivedMaps.length === 0);
  await waitForStateSaved(page);
  await page.getByTestId("close-archive-manager").click();
  await expect(page.getByTestId("archive-manager-modal")).toHaveCount(0);

  await page.getByTestId("open-archive-manager").click();
  await expect(page.getByTestId("archive-manager-modal")).toBeVisible();
  await expect(page.getByTestId("archive-manager-empty")).toBeVisible();
});

test("モーダルウィンドウでルートノードを管理できる", async ({ page }) => {
  await page.getByTestId("open-root-manager").click();
  await expect(page.getByTestId("root-manager-modal")).toBeVisible();
  await expect(page.getByTestId("root-manager-row")).toHaveCount(1);
  await expect(page.getByTestId("root-manager-close")).toBeDisabled();

  await page.getByTestId("root-manager-add").click();
  await expect(page.getByTestId("root-manager-row")).toHaveCount(2);
  await expect(page.getByTestId("root-tab")).toHaveCount(2);

  const firstRow = page.getByTestId("root-manager-row").first();
  await firstRow.getByTestId("root-manager-select").click();
  await expect(firstRow).toHaveClass(/active/);
  await expect(page.locator('[data-node-id="root"]')).toHaveCount(1);

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toBe("ルートタブ名");
    await dialog.accept("管理対象");
  });
  await firstRow.getByTestId("root-manager-rename").click();
  await expect(firstRow).toContainText("管理対象");
  await expect(page.getByTestId("root-tab").first()).toContainText("管理対象");

  await page.getByTestId("root-manager-row").nth(1).getByTestId("root-manager-close").click();
  await expect(page.getByTestId("root-manager-row")).toHaveCount(1);
  await expect(page.getByTestId("root-manager-close")).toBeDisabled();

  await page.getByTestId("close-root-manager").click();
  await expect(page.getByTestId("root-manager-modal")).toHaveCount(0);
});

test("管理とアーカイブのタブは右端に寄せて表示される", async ({ page }) => {
  await page.getByTestId("add-root-tab").click();

  const tabsBox = await page.getByTestId("root-tabs").boundingBox();
  const addBox = await page.getByTestId("add-root-tab").boundingBox();
  const managerBox = await page.getByTestId("open-root-manager").boundingBox();
  const archiveBox = await page.getByTestId("open-archive-manager").boundingBox();

  expect(tabsBox).not.toBeNull();
  expect(addBox).not.toBeNull();
  expect(managerBox).not.toBeNull();
  expect(archiveBox).not.toBeNull();
  expect(managerBox!.x).toBeGreaterThan(addBox!.x + addBox!.width + 40);
  expect(archiveBox!.x).toBeGreaterThan(managerBox!.x + managerBox!.width - 1);
  expect(archiveBox!.x + archiveBox!.width).toBeGreaterThan(tabsBox!.x + tabsBox!.width - 150);
});

test("キャンバスの空白を左クリックするとノード選択を解除できる", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/selected/);
  await expect(page.getByText("選択: 調査")).toBeVisible();

  await clickCanvasBackground(page);

  await expect(page.locator('[data-node-id="research"]')).not.toHaveClass(/selected/);
  await expect(page.getByText("選択: なし")).toBeVisible();
});

test("ノード未選択時はプロパティ欄が空欄で編集できない", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();
  await clickCanvasBackground(page);

  const propertyFields = page.locator(".property-grid input, .property-grid textarea, .property-grid select");
  await expect(propertyFields).toHaveCount(6);

  for (let index = 0; index < 6; index += 1) {
    await expect(propertyFields.nth(index)).toBeDisabled();
    await expect(propertyFields.nth(index)).toHaveValue("");
  }
});

test("プロパティパネルの編集欄はクリック時に編集カーソルを表示して直接編集できる", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();

  const nameInput = page.getByTestId("property-name");
  const detailInput = page.getByTestId("property-detail");

  await nameInput.click();
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveCSS("cursor", "text");
  await expect(nameInput).not.toHaveCSS("caret-color", "rgba(0, 0, 0, 0)");

  await nameInput.fill("調査タスク");
  await expect(page.locator('[data-node-id="research"] .node-label')).toContainText("調査タスク");

  await detailInput.click();
  await expect(detailInput).toBeFocused();
  await expect(detailInput).toHaveCSS("cursor", "text");
  await expect(detailInput).not.toHaveCSS("caret-color", "rgba(0, 0, 0, 0)");

  await detailInput.fill("利用者調査を進める");
  await expect(page.locator('[data-node-id="research"] .node-detail')).toContainText("利用者調査を進める");
});

test("ノード検索に該当するタブとノードが優しくハイライトされる", async ({ page }) => {
  await expect(page.getByTestId("clear-search")).toBeDisabled();
  await page.getByLabel("検索").fill("利用者");
  await expect(page.getByTestId("clear-search")).toBeEnabled();

  await expect(page.getByTestId("root-tab").first()).toHaveClass(/search-hit/);
  await expect(page.locator('[data-outline-node-id="research"]')).toHaveClass(/search-hit/);
  await expect(page.locator('[data-outline-node-id="persona"]')).toHaveClass(/search-hit/);
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/search-hit/);
  await expect(page.locator('[data-node-id="persona"]')).toHaveClass(/search-hit/);
  await expect(page.locator('[data-node-id="output"]')).not.toHaveClass(/search-hit/);

  await page.getByTestId("layout-table").click();
  await expect(page.locator('[data-testid="table-node-row"][data-node-id="research"]')).toHaveClass(/search-hit/);
  await expect(page.locator('[data-testid="table-node-row"][data-node-id="persona"]')).toHaveClass(/search-hit/);
  await expect(page.locator('[data-testid="table-node-row"][data-node-id="output"]')).not.toHaveClass(/search-hit/);

  await page.getByTestId("clear-search").click();
  await expect(page.getByLabel("検索")).toHaveValue("");
  await expect(page.getByTestId("clear-search")).toBeDisabled();
  await expect(page.getByTestId("root-tab").first()).not.toHaveClass(/search-hit/);
  await expect(page.locator('[data-testid="table-node-row"][data-node-id="research"]')).not.toHaveClass(/search-hit/);
});

test("右下ツリー表示、放射状表示、ツリー一覧を切り替えられる", async ({ page }) => {
  await page.getByTestId("layout-radial").click();
  await expect(page.getByTestId("status-bar")).toContainText("Layout: radial");
  await expect(page.locator(".mind-map.radial")).toBeVisible();

  await expect(page.getByTestId("layout-table")).toHaveText(/階層表示/);
  await expect(page.getByTestId("layout-table")).toHaveAttribute("title", "階層表示");
  await page.getByTestId("layout-table").click();
  await expect(page.getByTestId("status-bar")).toContainText("Layout: 階層表示");
  await expect(page.getByTestId("status-bar")).not.toContainText("Layout: table");
  await expect(page.getByTestId("table-view")).toBeVisible();
  await expect(page.locator(".canvas-header strong")).toHaveText("ツリー一覧");
  await expect(page.getByTestId("table-node-row")).toHaveCount(28);
  await expect(page.getByTestId("table-view")).toContainText("調査");
  await expect(page.getByTestId("table-view")).toContainText("右下ツリー");
  await expect(page.getByTestId("table-view").locator("thead th").first()).toHaveText("名称");

  await page.getByTestId("layout-tree").click();
  await expect(page.getByTestId("status-bar")).toContainText("Layout: tree");
  await expect(page.locator(".mind-map.tree")).toBeVisible();
});

test("放射状表示では楕円ノードと曲線エッジで表示される", async ({ page }) => {
  await page.getByTestId("layout-radial").click();

  await expect(page.locator('[data-node-id="root"] ellipse.node-shape')).toBeVisible();
  await expect(page.locator('[data-node-id="research"] ellipse.node-shape')).toBeVisible();
  await expect(page.locator('[data-node-id="root"] rect.node-shape')).toHaveCount(0);

  const radialEdgePath = await page.locator(".edges path").first().getAttribute("d");
  expect(radialEdgePath).not.toBeNull();
  expect(radialEdgePath).toContain(" C ");

  const radialNodeFit = await page.evaluate(() => {
    const pointInsideEllipse = (ellipse: DOMRect, x: number, y: number) => {
      const centerX = ellipse.left + ellipse.width / 2;
      const centerY = ellipse.top + ellipse.height / 2;
      const radiusX = ellipse.width / 2;
      const radiusY = ellipse.height / 2;
      const normalizedX = (x - centerX) / radiusX;
      const normalizedY = (y - centerY) / radiusY;
      return normalizedX * normalizedX + normalizedY * normalizedY <= 1.04;
    };

    const rectInsideEllipse = (ellipse: DOMRect, rect: DOMRect) =>
      [
        [rect.left, rect.top],
        [rect.right, rect.top],
        [rect.left, rect.bottom],
        [rect.right, rect.bottom],
      ].every(([x, y]) => pointInsideEllipse(ellipse, x, y));

    return ["root", "research", "attachment-samples"].map((nodeId) => {
      const node = document.querySelector(`[data-node-id="${nodeId}"]`);
      const ellipse = node?.querySelector("ellipse.node-shape")?.getBoundingClientRect();
      const toggle = node?.querySelector('[data-testid="node-task-toggle"]')?.getBoundingClientRect();
      const label = node?.querySelector(".node-label")?.getBoundingClientRect();
      const detail = node?.querySelector(".node-detail")?.getBoundingClientRect();
      const attachment = node?.querySelector(".attachment-badge")?.getBoundingClientRect();
      const collapse = node?.querySelector(".collapse-badge")?.getBoundingClientRect();

      return {
        nodeId,
        toggleInside: Boolean(ellipse && toggle && rectInsideEllipse(ellipse, toggle)),
        labelInside: Boolean(ellipse && label && rectInsideEllipse(ellipse, label)),
        detailInside: Boolean(ellipse && detail && rectInsideEllipse(ellipse, detail)),
        attachmentInside: attachment ? Boolean(ellipse && rectInsideEllipse(ellipse, attachment)) : true,
        collapseInside: collapse ? Boolean(ellipse && rectInsideEllipse(ellipse, collapse)) : true,
      };
    });
  });

  expect(radialNodeFit).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        nodeId: "root",
        toggleInside: true,
        labelInside: true,
        detailInside: true,
        collapseInside: true,
      }),
      expect.objectContaining({
        nodeId: "research",
        toggleInside: true,
        labelInside: true,
        detailInside: true,
        collapseInside: true,
      }),
      expect.objectContaining({
        nodeId: "attachment-samples",
        toggleInside: true,
        labelInside: true,
        detailInside: true,
        attachmentInside: true,
      }),
    ]),
  );

  const outputChildOverlap = await page.evaluate(() => {
    const nodeIds = ["file", "export", "attachment-samples"];
    const boxes = nodeIds.map((nodeId) => {
      const ellipse = document.querySelector(`[data-node-id="${nodeId}"] ellipse.node-shape`)?.getBoundingClientRect();
      if (!ellipse) {
        return { nodeId, found: false, overlaps: [] as string[] };
      }

      return {
        nodeId,
        found: true,
        left: ellipse.left,
        right: ellipse.right,
        top: ellipse.top,
        bottom: ellipse.bottom,
        overlaps: [] as string[],
      };
    });

    return boxes.map((box, index) => {
      if (!box.found) {
        return box;
      }

      const overlaps = boxes.slice(index + 1).flatMap((other) => {
        if (!other.found) {
          return [];
        }

        const isSeparated =
          box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top;
        return isSeparated ? [] : [other.nodeId];
      });

      return { ...box, overlaps };
    });
  });

  expect(outputChildOverlap).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ nodeId: "file", found: true, overlaps: [] }),
      expect.objectContaining({ nodeId: "export", found: true, overlaps: [] }),
      expect.objectContaining({ nodeId: "attachment-samples", found: true, overlaps: [] }),
    ]),
  );
});

test("ツリー一覧では行選択と完了切り替えがプロパティに反映される", async ({ page }) => {
  await page.getByTestId("layout-table").click();

  const researchRow = page.locator('[data-testid="table-node-row"][data-node-id="research"]');
  await researchRow.click();
  await expect(researchRow).toHaveClass(/selected/);
  await expect(page.getByText("選択: 調査")).toBeVisible();
  await expect(page.locator(".property-grid label").filter({ hasText: "名称" }).locator("input")).toHaveValue("調査");
  await expect(page.locator(".property-grid label").filter({ hasText: "ID" }).locator("input")).toHaveValue("1.1");
  await expect(researchRow.locator("td").last()).toHaveText("1.1");
  await expect(researchRow.locator("td").first()).toContainText("調査");

  await researchRow.getByTestId("table-node-task-toggle").click();
  await expect(researchRow).toHaveClass(/completed/);
  await expect(page.locator('[data-testid="table-node-row"][data-node-id="persona"]')).toHaveClass(/completed/);
  await expect(page.locator('[data-testid="table-node-row"][data-node-id="scene"]')).toHaveClass(/completed/);
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await expect(researchRow.locator(".tree-node-name")).toHaveCSS("text-decoration-line", /line-through/);
});

test("ツリー一覧の名称列は深さに応じてインデントとガイド線を表示する", async ({ page }) => {
  await page.getByTestId("layout-table").click();

  const rootName = page.locator('[data-testid="table-node-row"][data-node-id="root"] [data-testid="table-node-name"]');
  const researchName = page.locator('[data-testid="table-node-row"][data-node-id="research"] [data-testid="table-node-name"]');
  const personaName = page.locator('[data-testid="table-node-row"][data-node-id="persona"] [data-testid="table-node-name"]');
  const researchNameCell = page.locator('[data-testid="table-node-row"][data-node-id="research"] .tree-name-cell');

  await expect(rootName).toHaveAttribute("data-node-depth", "0");
  await expect(researchName).toHaveAttribute("data-node-depth", "1");
  await expect(personaName).toHaveAttribute("data-node-depth", "2");
  await expect(rootName).toHaveAttribute("data-tree-guides", "");
  await expect(researchName).toHaveAttribute("data-tree-guides", "1");
  await expect(personaName).toHaveAttribute("data-tree-guides", "11");
  await expect(researchName).toHaveClass(/has-parent/);
  await expect(personaName).toHaveClass(/has-parent/);
  await expect(researchNameCell).toHaveClass(/tree-column-cell/);
  await expect(researchNameCell).toHaveCSS("border-right-width", "1px");
  await expect(researchNameCell).toHaveCSS("border-bottom-width", "0px");

  const treeMetrics = await page.evaluate(() => {
    const read = (nodeId: string) => {
      const row = document.querySelector(`[data-testid="table-node-row"][data-node-id="${nodeId}"]`);
      const content = row?.querySelector('[data-testid="table-node-name"]');
      const label = row?.querySelector(".tree-node-name");
      const style = content ? window.getComputedStyle(content) : undefined;
      const afterStyle = content ? window.getComputedStyle(content, "::after") : undefined;
      const guides = Array.from(row?.querySelectorAll(".tree-node-guide") ?? []).map((guide) => {
        const guideStyle = window.getComputedStyle(guide);
        const contentRect = content?.getBoundingClientRect();
        const guideRect = guide.getBoundingClientRect();

        return {
          index: guide.getAttribute("data-tree-guide-index"),
          className: guide.className,
          leftFromContent: contentRect ? Math.round(guideRect.left - contentRect.left) : 0,
          topFromContent: contentRect ? Math.round(guideRect.top - contentRect.top) : 0,
          bottomFromContent: contentRect ? Math.round(contentRect.bottom - guideRect.bottom) : 0,
          borderLeftWidth: guideStyle.borderLeftWidth,
          borderLeftStyle: guideStyle.borderLeftStyle,
          borderLeftColor: guideStyle.borderLeftColor,
        };
      });

      return {
        paddingLeft: style ? Number.parseFloat(style.paddingLeft) : 0,
        labelLeft: label?.getBoundingClientRect().left ?? 0,
        treeGuides: content?.getAttribute("data-tree-guides") ?? "",
        guides,
        branchBorderTopWidth: afterStyle?.borderTopWidth ?? "0px",
        branchBorderTopStyle: afterStyle?.borderTopStyle ?? "",
        branchBorderTopColor: afterStyle?.borderTopColor ?? "",
      };
    };

    return {
      root: read("root"),
      research: read("research"),
      persona: read("persona"),
      scene: read("scene"),
      structure: read("structure"),
      rightBottomTree: read("tree"),
    };
  });

  expect(treeMetrics.research.paddingLeft).toBeGreaterThan(treeMetrics.root.paddingLeft);
  expect(treeMetrics.persona.paddingLeft).toBeGreaterThan(treeMetrics.research.paddingLeft);
  expect(treeMetrics.research.labelLeft).toBeGreaterThan(treeMetrics.root.labelLeft);
  expect(treeMetrics.persona.labelLeft).toBeGreaterThan(treeMetrics.research.labelLeft);
  expect(treeMetrics.research.guides).toHaveLength(1);
  expect(treeMetrics.research.guides[0]).toEqual(
    expect.objectContaining({
      index: "0",
      className: expect.stringContaining("continues"),
      leftFromContent: 7,
      borderLeftWidth: "2px",
      borderLeftStyle: "dashed",
      borderLeftColor: "rgb(112, 129, 148)",
    }),
  );
  expect(treeMetrics.persona.guides.map((guide) => guide.index)).toEqual(["0", "1"]);
  expect(treeMetrics.persona.guides.every((guide) => guide.className.includes("continues"))).toBe(true);
  expect(treeMetrics.scene.treeGuides).toBe("10");
  expect(treeMetrics.scene.guides.map((guide) => guide.index)).toEqual(["0", "1"]);
  expect(treeMetrics.scene.guides[1].className).toContain("ends");
  expect(treeMetrics.scene.guides[1].bottomFromContent).toBeGreaterThanOrEqual(10);
  expect(treeMetrics.structure.guides.map((guide) => guide.index)).toEqual(["0"]);
  expect(treeMetrics.structure.guides[0].className).toContain("continues");
  expect(treeMetrics.structure.guides.some((guide) => guide.index === "1")).toBe(false);
  expect(treeMetrics.rightBottomTree.treeGuides).toBe("00");
  expect(treeMetrics.rightBottomTree.guides.map((guide) => guide.index)).toEqual(["1"]);
  expect(treeMetrics.rightBottomTree.guides[0].className).toContain("ends");
  expect(treeMetrics.research.branchBorderTopWidth).toBe("2px");
  expect(treeMetrics.research.branchBorderTopStyle).toBe("dashed");
  expect(treeMetrics.research.branchBorderTopColor).toBe("rgb(112, 129, 148)");

  await page.screenshot({ path: "output/playwright/tree-list-view.png", fullPage: true });
});

test("ツリー一覧の名称列境界はヘッダーと行で同期しドラッグで変更できる", async ({ page }) => {
  await page.getByTestId("layout-table").click();

  const metricsBefore = await page.evaluate(() => {
    const nameHeader = document.querySelector(".table-view thead th:nth-child(1)")?.getBoundingClientRect();
    const detailHeader = document.querySelector(".table-view thead th:nth-child(2)")?.getBoundingClientRect();
    const nameCell = document
      .querySelector('[data-testid="table-node-row"][data-node-id="research"] .tree-name-cell')
      ?.getBoundingClientRect();
    const detailCell = document
      .querySelector('[data-testid="table-node-row"][data-node-id="research"] td:nth-child(2)')
      ?.getBoundingClientRect();

    return {
      headerRight: nameHeader?.right ?? 0,
      detailHeaderLeft: detailHeader?.left ?? 0,
      cellRight: nameCell?.right ?? 0,
      detailCellLeft: detailCell?.left ?? 0,
      width: nameHeader?.width ?? 0,
    };
  });

  expect(Math.abs(metricsBefore.headerRight - metricsBefore.cellRight)).toBeLessThanOrEqual(1);
  expect(Math.abs(metricsBefore.detailHeaderLeft - metricsBefore.detailCellLeft)).toBeLessThanOrEqual(1);

  const handle = page.getByTestId("table-name-column-resize");
  await expect(handle).toHaveAttribute("role", "separator");
  await expect(handle).toHaveAttribute("aria-orientation", "vertical");

  const handleBox = await handle.boundingBox();
  expect(handleBox).not.toBeNull();

  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2 + 80, handleBox!.y + handleBox!.height / 2);
  await page.mouse.up();

  const metricsAfter = await page.evaluate(() => {
    const nameHeader = document.querySelector(".table-view thead th:nth-child(1)")?.getBoundingClientRect();
    const nameCell = document
      .querySelector('[data-testid="table-node-row"][data-node-id="research"] .tree-name-cell')
      ?.getBoundingClientRect();

    return {
      headerRight: nameHeader?.right ?? 0,
      cellRight: nameCell?.right ?? 0,
      width: nameHeader?.width ?? 0,
    };
  });

  expect(metricsAfter.width).toBeGreaterThan(metricsBefore.width + 50);
  expect(Math.abs(metricsAfter.headerRight - metricsAfter.cellRight)).toBeLessThanOrEqual(1);
  await expect(handle).toHaveAttribute("aria-valuenow", String(Math.round(metricsAfter.width)));
});

test("階層構造を構造化テキストのMarkdownとして出力できる", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();
  await page.locator('[data-node-id="research"]').getByTestId("node-task-toggle").click();
  await page.getByTestId("export-markdown").click();

  await expect(page.getByTestId("status-bar")).toContainText("Markdown: exported 新しい構想-構造化テキスト.md");
  const exported = await page.evaluate(() => window.__exportedMarkdown);

  expect(exported?.fileName).toBe("新しい構想-構造化テキスト.md");
  expect(exported?.content).toContain("# 新しい構想");
  expect(exported?.content).toContain("## 概要");
  expect(exported?.content).toContain("- ノード数: 28");
  expect(exported?.content).toContain("## 階層構造");
  expect(exported?.content).toContain("- ルートID: `1`");
  expect(exported?.content).toContain("- [ ] **1 新しい構想** - 中心テーマ");
  expect(exported?.content).toContain("  - [x] **1.1 調査** - 利用者と課題");
  expect(exported?.content).toContain("    - [x] **1.1.1 利用者像** - 誰が使うか");
  expect(exported?.content).toContain("## ノード詳細");
  expect(exported?.content).toContain("### 1.1 調査");
  expect(exported?.content).toContain("- ID: `1.1`");
  expect(exported?.content).toContain("- 状態: 完了");
});

test("右クリックドラッグでキャンバス全体を移動できる", async ({ page }) => {
  const canvas = page.getByTestId("mind-map");
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  const layer = page.getByTestId("viewport-layer");
  const before = await layer.getAttribute("transform");
  await expect(layer.locator(".canvas-grid")).toHaveCount(1);

  await page.mouse.move(canvasBox!.x + 420, canvasBox!.y + 260);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(canvasBox!.x + 510, canvasBox!.y + 315);
  await page.mouse.up({ button: "right" });

  await expect(layer).not.toHaveAttribute("transform", before ?? "");
});

test("ホイール1回のキャンバスズームは5%ずつ変化する", async ({ page }) => {
  const canvasBox = await page.getByTestId("canvas-frame").boundingBox();
  expect(canvasBox).not.toBeNull();

  await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2);
  await page.mouse.wheel(0, 520);

  await expect(page.getByTestId("status-bar")).toContainText("Zoom: 95%");

  await page.mouse.wheel(0, -520);

  await expect(page.getByTestId("status-bar")).toContainText("Zoom: 100%");
});

test("ホイール縮小でキャンバスが白画面化しない", async ({ page }) => {
  const canvasBox = await page.getByTestId("canvas-frame").boundingBox();
  expect(canvasBox).not.toBeNull();

  await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2);
  for (let i = 0; i < 24; i += 1) {
    await page.mouse.wheel(0, 520);
  }

  await expect(page.getByTestId("status-bar")).toContainText("Zoom: 40%");
  await expect.poll(() => visibleNodeCount(page)).toBeGreaterThan(0);
});

test("左アウトラインの右クリックメニューから子ノードを追加できる", async ({ page }) => {
  await page.locator('[data-outline-node-id="research"]').click({ button: "right" });
  await expect(page.getByTestId("node-context-menu")).toBeVisible();

  await page.getByTestId("context-add-child").click();

  await expect(page.locator(".map-node")).toHaveCount(29);
  await expect(page.getByTestId("status-bar")).toContainText("Nodes: 29");
  await expect(page.locator('[data-outline-node-id="custom-1"]')).toContainText("新規ノード 1");
  await expect(page.locator('[data-outline-node-id="custom-1"]')).toContainText("1.1.3");
});

test("アウトラインの階層行は高密度に表示される", async ({ page }) => {
  const rootBox = await page.locator('[data-outline-node-id="root"]').boundingBox();
  const researchBox = await page.locator('[data-outline-node-id="research"]').boundingBox();
  const researchPadding = await page.locator('[data-outline-node-id="research"]').evaluate((node) => getComputedStyle(node).paddingLeft);
  const personaPadding = await page.locator('[data-outline-node-id="persona"]').evaluate((node) => getComputedStyle(node).paddingLeft);

  await expect(page.locator('[data-outline-node-id="root"]')).toContainText("1");
  await expect(page.locator('[data-outline-node-id="research"]')).toContainText("1.1");
  await expect(page.locator('[data-outline-node-id="persona"]')).toContainText("1.1.1");
  expect(rootBox).not.toBeNull();
  expect(researchBox).not.toBeNull();
  expect(rootBox!.height).toBeLessThanOrEqual(18);
  expect(researchBox!.y - rootBox!.y).toBeLessThanOrEqual(18);
  expect(Number.parseFloat(personaPadding)).toBeGreaterThan(Number.parseFloat(researchPadding));
});

test("キャンバス内ノードの右クリックメニューからノードを削除できる", async ({ page }) => {
  await page.locator('[data-node-id="link"]').click({ button: "right" });
  await expect(page.getByTestId("node-context-menu")).toBeVisible();

  await page.getByTestId("context-delete-node").click();

  await expect(page.locator(".map-node")).toHaveCount(25);
  await expect(page.locator('[data-node-id="link"]')).toHaveCount(0);
  await expect(page.getByTestId("status-bar")).toContainText("Nodes: 25");
});

test("キャンバス内ノードの右クリックメニューから配下を折りたたみ展開できる", async ({ page }) => {
  const stateBefore = await readSharedState(page);
  const researchBefore = findNodeInState(stateBefore.maps[0].root, "research");
  const totalNodeCount = countNodesInState(stateBefore.maps[0].root);
  const expectedCollapsedCount = totalNodeCount - (countNodesInState(researchBefore) - 1);

  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await expect(page.getByTestId("node-context-menu")).toBeVisible();
  await expect(page.getByTestId("context-toggle-collapse")).toContainText("配下を折りたたむ");

  await page.getByTestId("context-toggle-collapse").click();
  await waitForSharedState(page, (state) => state.collapsedNodeIds.includes("research"));

  await expect(page.locator(".map-node")).toHaveCount(expectedCollapsedCount);
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);
  await expect(page.locator('[data-node-id="scene"]')).toHaveCount(0);
  await expect(page.getByTestId("status-bar")).toContainText(`Nodes: ${expectedCollapsedCount}`);

  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await expect(page.getByTestId("context-toggle-collapse")).toContainText("配下を展開");
  await page.getByTestId("context-toggle-collapse").click();
  await waitForSharedState(page, (state) => !state.collapsedNodeIds.includes("research"));

  await expect(page.locator(".map-node")).toHaveCount(totalNodeCount);
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(1);
  await expect(page.locator('[data-node-id="scene"]')).toHaveCount(1);
});

test("キャンバス内ノードの折りたたみボタンから配下を折りたためる", async ({ page }) => {
  const researchToggle = page.locator('[data-node-id="research"] [data-testid="node-collapse-toggle"]');

  await researchToggle.click();

  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/collapsed/);
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);
  await expect(page.locator('[data-node-id="scene"]')).toHaveCount(0);
  await expect(page.getByText("選択: 調査")).toBeVisible();

  await researchToggle.click();

  await expect(page.locator('[data-node-id="research"]')).not.toHaveClass(/collapsed/);
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(1);
  await expect(page.locator('[data-node-id="scene"]')).toHaveCount(1);
});

test("ノードの完了切り替えは配下ノードにも反映される", async ({ page }) => {
  const researchToggle = page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]');
  const personaToggle = page.locator('[data-node-id="persona"] [data-testid="node-task-toggle"]');
  const sceneToggle = page.locator('[data-node-id="scene"] [data-testid="node-task-toggle"]');
  const structureToggle = page.locator('[data-node-id="structure"] [data-testid="node-task-toggle"]');

  await researchToggle.click();

  await expect(researchToggle).toHaveAttribute("data-completed", "true");
  await expect(personaToggle).toHaveAttribute("data-completed", "true");
  await expect(sceneToggle).toHaveAttribute("data-completed", "true");
  await expect(structureToggle).toHaveAttribute("data-completed", "false");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await expect(page.getByTestId("property-status")).toHaveValue("completed");
  await expect(page.locator('[data-node-id="research"] .node-label')).toHaveCSS("text-decoration-line", "line-through");
  await expect(page.locator('[data-node-id="research"] .node-detail')).toHaveCSS("text-decoration-line", "none");

  await researchToggle.click();

  await expect(researchToggle).toHaveAttribute("data-completed", "false");
  await expect(personaToggle).toHaveAttribute("data-completed", "false");
  await expect(sceneToggle).toHaveAttribute("data-completed", "false");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 1");
  await expect(page.getByTestId("property-status")).toHaveValue("incomplete");
  await expect(page.locator('[data-node-id="research"] .node-label')).toHaveCSS("text-decoration-line", "none");
});

test("プロパティパネルの状態変更は配下ノードにも反映される", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();

  const statusSelect = page.getByTestId("property-status");
  const researchToggle = page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]');
  const personaToggle = page.locator('[data-node-id="persona"] [data-testid="node-task-toggle"]');
  const sceneToggle = page.locator('[data-node-id="scene"] [data-testid="node-task-toggle"]');

  await expect(statusSelect).toHaveValue("incomplete");
  await statusSelect.selectOption("completed");

  await expect(statusSelect).toHaveValue("completed");
  await expect(researchToggle).toHaveAttribute("data-completed", "true");
  await expect(personaToggle).toHaveAttribute("data-completed", "true");
  await expect(sceneToggle).toHaveAttribute("data-completed", "true");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await expect(page.locator('[data-node-id="research"] .node-label')).toHaveCSS("text-decoration-line", "line-through");

  await statusSelect.selectOption("incomplete");

  await expect(researchToggle).toHaveAttribute("data-completed", "false");
  await expect(personaToggle).toHaveAttribute("data-completed", "false");
  await expect(sceneToggle).toHaveAttribute("data-completed", "false");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 1");
  await expect(page.locator('[data-node-id="research"] .node-label')).toHaveCSS("text-decoration-line", "none");
});

test("ノード状態と開閉状態は次回表示で復元される", async ({ page }) => {
  await page.getByTestId("layout-radial").click();
  await waitForSharedState(page, (state) => state.layoutMode === "radial");

  const researchToggle = page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]');
  const personaToggle = page.locator('[data-node-id="persona"] [data-testid="node-task-toggle"]');
  const sceneToggle = page.locator('[data-node-id="scene"] [data-testid="node-task-toggle"]');
  await researchToggle.click();
  await expect(researchToggle).toHaveAttribute("data-completed", "true");
  await expect(personaToggle).toHaveAttribute("data-completed", "true");
  await expect(sceneToggle).toHaveAttribute("data-completed", "true");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await waitForSharedState(page, (state) => Boolean(findNodeInState(state.maps[0].root, "research")?.completed));
  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await page.getByTestId("context-toggle-collapse").click();

  await expect(page.getByTestId("status-bar")).toContainText("Layout: radial");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);

  await expect
    .poll(async () => {
      const state = await readSharedState(page);
      const research = findNodeInState(state.maps[0].root, "research");
      return {
        layoutMode: state.layoutMode,
        researchCompleted: Boolean(research?.completed),
        collapsed: state.collapsedNodeIds.includes("research"),
      };
    })
    .toEqual({ layoutMode: "radial", researchCompleted: true, collapsed: true });
  await page.reload();

  await expect(page.getByTestId("status-bar")).toContainText("Layout: radial");
  await expect(page.getByTestId("status-bar")).toContainText("Done: 4");
  await expect(page.locator('[data-node-id="research"] [data-testid="node-task-toggle"]')).toHaveAttribute("data-completed", "true");
  await expect(page.locator('[data-node-id="research"]')).toHaveClass(/collapsed/);
  await expect(page.locator('[data-node-id="persona"]')).toHaveCount(0);
  await expect(page.getByText("選択: 調査")).toBeVisible();
});

test("選択ノードに複数のローカルファイルを紐づけて先頭ファイルを開ける", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();

  await page.getByTestId("attach-file").click();

  await expect(page.getByTestId("attached-file-row")).toHaveCount(2);
  await expect(page.getByTestId("attached-file-list")).toContainText("sample.txt");
  await expect(page.getByTestId("attached-file-list")).toContainText("notes.md");
  await expect(page.getByTestId("status-bar")).toContainText("File: linked 2 files");

  await page.getByTestId("open-file").click();

  await expect(page.getByTestId("status-bar")).toContainText("File: opened sample.txt");
  await expect.poll(() => page.evaluate(() => window.__openedFilePath)).toBe("C:\\tmp\\sample.txt");
});

test("選択ノードにURLを紐づけてサイトを開ける", async ({ page }) => {
  page.on("dialog", async (dialog) => {
    expect(dialog.type()).toBe("prompt");
    await dialog.accept("https://example.com/docs");
  });

  await page.locator('[data-node-id="research"]').click();
  await page.getByTestId("attach-url").click();

  await expect(page.getByTestId("attached-file-row")).toHaveCount(1);
  await expect(page.getByTestId("attached-file-list")).toContainText("URL");
  await expect(page.getByTestId("attached-file-list")).toContainText("example.com");
  await expect(page.getByTestId("status-bar")).toContainText("Link: linked example.com");

  await page.getByTestId("open-file").click();

  await expect(page.getByTestId("status-bar")).toContainText("Link: opened example.com");
  await expect.poll(() => page.evaluate(() => window.__openedUrl)).toBe("https://example.com/docs");
});

test("選択ノードにフォルダーを紐づけてフォルダーを開ける", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();
  await page.getByTestId("attach-folder").click();

  await expect(page.getByTestId("attached-file-row")).toHaveCount(1);
  await expect(page.getByTestId("attached-file-list")).toContainText("フォルダー");
  await expect(page.getByTestId("attached-file-list")).toContainText("project");
  await expect(page.getByTestId("status-bar")).toContainText("Folder: linked project");

  await page.getByTestId("open-file").click();

  await expect(page.getByTestId("status-bar")).toContainText("Folder: opened project");
  await expect.poll(() => page.evaluate(() => window.__openedFilePath)).toBe("C:\\tmp\\project");
});

test("右クリックメニューからローカルファイルを紐づけて開ける", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await page.getByTestId("context-attach-file").click();

  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await expect(page.getByTestId("context-open-file")).toBeEnabled();
  await page.getByTestId("context-open-file").click();

  await expect.poll(() => page.evaluate(() => window.__openedFilePath)).toBe("C:\\tmp\\sample.txt");
});

test("右クリックメニューからURLを紐づけて開ける", async ({ page }) => {
  page.on("dialog", async (dialog) => {
    await dialog.accept("https://openai.com/");
  });

  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await page.getByTestId("context-attach-url").click();

  const urlRow = page.locator('[data-file-path="https://openai.com/"]');
  await expect(urlRow).toContainText("URL");
  await urlRow.click({ button: "right" });
  await expect(page.getByTestId("file-context-menu")).toBeVisible();
  await expect(page.getByTestId("file-menu-show-folder")).toBeDisabled();
  await page.getByTestId("file-menu-open").click();

  await expect.poll(() => page.evaluate(() => window.__openedUrl)).toBe("https://openai.com/");
});

test("右クリックメニューからフォルダーを紐づけて開ける", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click({ button: "right" });
  await page.getByTestId("context-attach-folder").click();

  const folderRow = page.locator('[data-file-path="C:\\\\tmp\\\\project"]');
  await expect(folderRow).toContainText("フォルダー");
  await folderRow.click({ button: "right" });
  await expect(page.getByTestId("file-context-menu")).toBeVisible();
  await expect(page.getByTestId("file-menu-show-folder")).toBeDisabled();
  await page.getByTestId("file-menu-open").click();

  await expect.poll(() => page.evaluate(() => window.__openedFilePath)).toBe("C:\\tmp\\project");
});

test("紐づきファイルの右クリックメニューから既定アプリと親フォルダーを開ける", async ({ page }) => {
  await page.locator('[data-node-id="research"]').click();
  await page.getByTestId("attach-file").click();
  await waitForStateSaved(page);

  const notesRowSelector = '[data-file-path="C:\\\\tmp\\\\notes.md"]';
  const notesRow = page.locator(notesRowSelector);
  await expect(notesRow).toBeVisible();
  await notesRow.click({ button: "right" });
  await expect(page.getByTestId("file-context-menu")).toBeVisible();

  await page.getByTestId("file-menu-open").click();
  await expect.poll(() => page.evaluate(() => window.__openedFilePath)).toBe("C:\\tmp\\notes.md");
  await waitForStateSaved(page);

  const refreshedNotesRow = page.locator(notesRowSelector);
  await expect(refreshedNotesRow).toBeVisible();
  await refreshedNotesRow.click({ button: "right" });
  await page.getByTestId("file-menu-show-folder").click();
  await expect.poll(() => page.evaluate(() => window.__shownFilePath)).toBe("C:\\tmp\\notes.md");
});

test("ノードごとに追加情報と備考の長文メモを保存できる", async ({ page }) => {
  const researchNotes = "調査ノードの追加情報\n利用者インタビューのメモ\n次回確認事項をここに残す";
  const structureNotes = "構造ノードの備考\nノード編集と接続線の仕様を詰める";

  await page.locator('[data-node-id="research"]').click();
  await page.getByTestId("node-notes").fill(researchNotes);
  await expect(page.getByTestId("node-notes")).toHaveValue(researchNotes);

  await page.locator('[data-node-id="structure"]').click();
  await expect(page.getByTestId("node-notes")).toHaveValue("");
  await page.getByTestId("node-notes").fill(structureNotes);
  await expect(page.getByTestId("node-notes")).toHaveValue(structureNotes);

  await page.locator('[data-node-id="research"]').click();
  await expect(page.getByTestId("node-notes")).toHaveValue(researchNotes);
});

test("プロパティと追加情報のコピーボタンで各テキストをコピーできる", async ({ page }) => {
  const name = "コピー確認ノード";
  const detail = "説明欄からコピーされる本文";
  const notes = "追加情報のコピー確認\n備考も含めてコピーする";

  await page.evaluate(() => {
    const targetWindow = window as typeof window & { __clipboardWrites: string[] };
    targetWindow.__clipboardWrites = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          targetWindow.__clipboardWrites.push(text);
        },
      },
    });
  });

  await page.locator('[data-node-id="research"]').click();
  await page.getByTestId("property-name").fill(name);
  await page.getByTestId("property-detail").fill(detail);
  await page.getByTestId("node-notes").fill(notes);
  await expect(page.getByTestId("property-name")).toHaveValue(name);
  await expect(page.getByTestId("property-detail")).toHaveValue(detail);
  await expect(page.getByTestId("node-notes")).toHaveValue(notes);

  await page.getByTestId("copy-property-name").click();
  await expect(page.getByTestId("copy-property-name")).toHaveAttribute("title", "コピーしました");
  await page.getByTestId("copy-property-detail").click();
  await expect(page.getByTestId("copy-property-detail")).toHaveAttribute("title", "コピーしました");
  await page.getByTestId("copy-node-notes").click();
  await expect(page.getByTestId("copy-node-notes")).toHaveAttribute("title", "コピーしました");

  await expect
    .poll(() =>
      page.evaluate(() => {
        const targetWindow = window as typeof window & { __clipboardWrites?: string[] };
        return targetWindow.__clipboardWrites ?? [];
      }),
    )
    .toEqual([name, detail, notes]);
});

test("プロパティ系パネルは追加情報・備考の左隣に表示される", async ({ page }) => {
  const outlineBox = await page.getByTestId("outline-pane").boundingBox();
  const propertyBox = await page.getByTestId("property-pane").boundingBox();
  const canvasBox = await page.getByTestId("canvas-frame").boundingBox();
  const notesBox = await page.getByTestId("node-notes-panel").boundingBox();

  expect(outlineBox).not.toBeNull();
  expect(propertyBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  expect(notesBox).not.toBeNull();
  expect(Math.abs(propertyBox!.y - outlineBox!.y)).toBeLessThan(1);
  expect(propertyBox!.height).toBeGreaterThan(outlineBox!.height - 2);
  expect(canvasBox!.x).toBeGreaterThanOrEqual(outlineBox!.x + outlineBox!.width - 1);
  expect(propertyBox!.x).toBeGreaterThanOrEqual(canvasBox!.x + canvasBox!.width - 1);
  expect(notesBox!.x).toBeGreaterThanOrEqual(propertyBox!.x + propertyBox!.width - 1);
  await expect(page.getByTestId("property-pane")).toContainText("プロパティ");
  await expect(page.getByTestId("property-pane")).toContainText("紐づきファイル");
  await expect(page.getByTestId("property-pane")).toContainText("配下ノード");
});

test("プロパティ系パネルは個別に折りたためて残りの領域が広がる", async ({ page }) => {
  const filesBefore = await page.getByTestId("attached-file-list").boundingBox();
  const childrenBefore = await page.getByTestId("child-node-list").boundingBox();

  expect(filesBefore).not.toBeNull();
  expect(childrenBefore).not.toBeNull();

  await page.getByTestId("toggle-property-panel").click();

  const filesAfter = await page.getByTestId("attached-file-list").boundingBox();
  const childrenAfter = await page.getByTestId("child-node-list").boundingBox();

  expect(filesAfter).not.toBeNull();
  expect(childrenAfter).not.toBeNull();
  await expect(page.getByTestId("toggle-property-panel")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".property-grid")).toHaveCount(0);
  expect(filesAfter!.height + childrenAfter!.height).toBeGreaterThan(filesBefore!.height + childrenBefore!.height + 80);
  await waitForSharedState(page, (state) => state.detailPanelCollapsed.property === true);

  await page.getByTestId("toggle-files-panel").click();

  await expect(page.getByTestId("toggle-files-panel")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("attached-file-list").locator("table")).toHaveCount(0);
  await waitForSharedState(
    page,
    (state) =>
      state.detailPanelCollapsed.property === true &&
      state.detailPanelCollapsed.files === true &&
      state.detailPanelCollapsed.children === false,
  );
  await page.reload();

  await expect(page.getByTestId("toggle-property-panel")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("toggle-files-panel")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".property-grid")).toHaveCount(0);
  await expect(page.getByTestId("attached-file-list").locator("table")).toHaveCount(0);
});

test("パネル境界をドラッグして横幅を調整できる", async ({ page }) => {
  const propertyBefore = await page.getByTestId("property-pane").boundingBox();
  const canvasBefore = await page.getByTestId("canvas-frame").boundingBox();
  const handle = await page.getByTestId("resize-property-canvas").boundingBox();

  expect(propertyBefore).not.toBeNull();
  expect(canvasBefore).not.toBeNull();
  expect(handle).not.toBeNull();

  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 + 70, handle!.y + handle!.height / 2);
  await page.mouse.up();

  const propertyAfter = await page.getByTestId("property-pane").boundingBox();
  const canvasAfter = await page.getByTestId("canvas-frame").boundingBox();

  expect(propertyAfter).not.toBeNull();
  expect(canvasAfter).not.toBeNull();
  expect(canvasAfter!.width).toBeGreaterThan(canvasBefore!.width + 45);
  expect(propertyAfter!.x).toBeGreaterThan(propertyBefore!.x + 45);
  expect(propertyAfter!.width).toBeLessThan(propertyBefore!.width - 45);
});

test("ワークベンチの主要パネルは個別に非表示と再表示ができる", async ({ page }) => {
  await waitForStateStoreReady(page);

  const canvasBefore = await page.getByTestId("canvas-frame").boundingBox();
  expect(canvasBefore).not.toBeNull();

  await page.getByTestId("toggle-outline-pane").click();
  await page.getByTestId("toggle-property-pane").click();
  await page.getByTestId("toggle-notes-pane").click();

  await expect(page.getByTestId("outline-pane")).toHaveCount(0);
  await expect(page.getByTestId("property-pane")).toHaveCount(0);
  await expect(page.getByTestId("node-notes-panel")).toHaveCount(0);
  await expect(page.getByTestId("resize-outline-property")).toHaveCount(0);
  await expect(page.getByTestId("resize-property-canvas")).toHaveCount(0);
  await expect(page.getByTestId("resize-canvas-notes")).toHaveCount(0);
  await expect(page.getByTestId("toggle-outline-pane")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("toggle-property-pane")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("toggle-notes-pane")).toHaveAttribute("aria-pressed", "false");

  const canvasAfter = await page.getByTestId("canvas-frame").boundingBox();
  expect(canvasAfter).not.toBeNull();
  expect(canvasAfter!.width).toBeGreaterThan(canvasBefore!.width + 200);
  await waitForSharedState(
    page,
    (state) =>
      state.workbenchPanelVisibility.outline === false &&
      state.workbenchPanelVisibility.canvas === true &&
      state.workbenchPanelVisibility.property === false &&
      state.workbenchPanelVisibility.notes === false,
  );

  await page.reload();
  await waitForStateStoreReady(page);

  await expect(page.getByTestId("toggle-outline-pane")).toBeVisible();
  await expect(page.getByTestId("toggle-outline-pane")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("toggle-property-pane")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("toggle-notes-pane")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("outline-pane")).toHaveCount(0);
  await expect(page.getByTestId("property-pane")).toHaveCount(0);
  await expect(page.getByTestId("node-notes-panel")).toHaveCount(0);
  await expect(page.getByTestId("mind-map")).toBeVisible();

  await page.getByTestId("toggle-outline-pane").click();
  await page.getByTestId("toggle-property-pane").click();
  await page.getByTestId("toggle-notes-pane").click();

  await expect(page.getByTestId("outline-pane")).toBeVisible();
  await expect(page.getByTestId("property-pane")).toBeVisible();
  await expect(page.getByTestId("node-notes-panel")).toBeVisible();
  await expect(page.getByTestId("resize-outline-property")).toBeVisible();
  await expect(page.getByTestId("resize-property-canvas")).toBeVisible();
  await expect(page.getByTestId("resize-canvas-notes")).toBeVisible();

  await page.getByTestId("toggle-canvas-pane").click();
  await expect(page.getByTestId("canvas-frame")).toHaveCount(0);
  await expect(page.getByTestId("toggle-canvas-pane")).toBeVisible();
  await expect(page.getByTestId("toggle-canvas-pane")).toHaveAttribute("aria-pressed", "false");

  await page.getByTestId("toggle-canvas-pane").click();
  await expect(page.getByTestId("canvas-frame")).toBeVisible();
  await waitForSharedState(
    page,
    (state) =>
      state.workbenchPanelVisibility.outline === true &&
      state.workbenchPanelVisibility.canvas === true &&
      state.workbenchPanelVisibility.property === true &&
      state.workbenchPanelVisibility.notes === true,
  );
});

test("中間パネルを非表示にしても残った隣接パネル間をリサイズできる", async ({ page }) => {
  await waitForStateStoreReady(page);

  await page.getByTestId("toggle-property-pane").click();

  const canvasBefore = await page.getByTestId("canvas-frame").boundingBox();
  const notesBefore = await page.getByTestId("node-notes-panel").boundingBox();
  const canvasNotesHandle = await page.getByTestId("resize-canvas-notes").boundingBox();

  expect(canvasBefore).not.toBeNull();
  expect(notesBefore).not.toBeNull();
  expect(canvasNotesHandle).not.toBeNull();
  await expect(page.getByTestId("property-pane")).toHaveCount(0);
  await expect(page.getByTestId("resize-property-canvas")).toHaveCount(0);

  await page.mouse.move(
    canvasNotesHandle!.x + canvasNotesHandle!.width / 2,
    canvasNotesHandle!.y + canvasNotesHandle!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    canvasNotesHandle!.x + canvasNotesHandle!.width / 2 + 70,
    canvasNotesHandle!.y + canvasNotesHandle!.height / 2,
  );
  await page.mouse.up();

  const canvasAfter = await page.getByTestId("canvas-frame").boundingBox();
  const notesAfter = await page.getByTestId("node-notes-panel").boundingBox();

  expect(canvasAfter).not.toBeNull();
  expect(notesAfter).not.toBeNull();
  expect(canvasAfter!.width).toBeGreaterThan(canvasBefore!.width + 45);
  expect(notesAfter!.width).toBeLessThan(notesBefore!.width - 45);

  await page.getByTestId("toggle-property-pane").click();
  await page.getByTestId("toggle-canvas-pane").click();

  const outlineBefore = await page.getByTestId("outline-pane").boundingBox();
  const propertyBefore = await page.getByTestId("property-pane").boundingBox();
  const outlinePropertyHandle = await page.getByTestId("resize-outline-property").boundingBox();

  expect(outlineBefore).not.toBeNull();
  expect(propertyBefore).not.toBeNull();
  expect(outlinePropertyHandle).not.toBeNull();
  await expect(page.getByTestId("canvas-frame")).toHaveCount(0);
  await expect(page.getByTestId("resize-property-canvas")).toHaveCount(0);

  await page.mouse.move(
    outlinePropertyHandle!.x + outlinePropertyHandle!.width / 2,
    outlinePropertyHandle!.y + outlinePropertyHandle!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    outlinePropertyHandle!.x + outlinePropertyHandle!.width / 2 + 60,
    outlinePropertyHandle!.y + outlinePropertyHandle!.height / 2,
  );
  await page.mouse.up();

  const outlineAfter = await page.getByTestId("outline-pane").boundingBox();
  const propertyAfter = await page.getByTestId("property-pane").boundingBox();

  expect(outlineAfter).not.toBeNull();
  expect(propertyAfter).not.toBeNull();
  expect(outlineAfter!.width).toBeGreaterThan(outlineBefore!.width + 35);
  expect(propertyAfter!.width).toBeLessThan(propertyBefore!.width - 35);

  await page.getByTestId("toggle-canvas-pane").click();
  await expect(page.getByTestId("canvas-frame")).toBeVisible();
  await waitForSharedState(
    page,
    (state) =>
      state.workbenchPanelVisibility.outline === true &&
      state.workbenchPanelVisibility.canvas === true &&
      state.workbenchPanelVisibility.property === true &&
      state.workbenchPanelVisibility.notes === true,
  );
});

test("ネオンモードのベースグリッドは拡張したキャンバス全体を一層で覆う", async ({ page }) => {
  await page.getByTestId("toggle-theme").click();
  await page.getByTestId("toggle-theme").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "neon");
  await expect(page.locator(".neon-space-grid")).toHaveCount(0);
  await expect(page.locator(".neon-space-grid-coarse")).toHaveCount(0);

  const canvasBefore = await page.getByTestId("canvas-frame").boundingBox();
  const handle = await page.getByTestId("resize-property-canvas").boundingBox();

  expect(canvasBefore).not.toBeNull();
  expect(handle).not.toBeNull();

  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 + 560, handle!.y + handle!.height / 2);
  await page.mouse.up();

  await expect.poll(async () => {
    const current = await page.getByTestId("canvas-frame").boundingBox();
    return Math.round(current?.width ?? 0);
  }).toBeGreaterThan(Math.round(canvasBefore!.width + 520));

  const gridCoverage = await page.evaluate(() => {
    const frame = document.querySelector('[data-testid="canvas-frame"]') as HTMLElement | null;
    const canvas = document.querySelector('[data-testid="mind-map"]') as SVGSVGElement | null;
    const grid = document.querySelector(".canvas-grid") as SVGGraphicsElement | null;
    const frameRect = frame?.getBoundingClientRect();
    const canvasRect = canvas?.getBoundingClientRect();
    const gridRect = grid?.getBoundingClientRect();
    const viewBox = canvas?.viewBox.baseVal;
    const frameBackgroundImage = frame ? getComputedStyle(frame).backgroundImage : "";

    return {
      frameWidth: frameRect?.width ?? 0,
      canvasWidth: canvasRect?.width ?? 0,
      gridLeft: gridRect?.left ?? 0,
      gridRight: gridRect?.right ?? 0,
      frameLeft: frameRect?.left ?? 0,
      frameRight: frameRect?.right ?? 0,
      canvasLeft: canvasRect?.left ?? 0,
      canvasRight: canvasRect?.right ?? 0,
      viewBoxWidth: viewBox?.width ?? 0,
      viewBoxHeight: viewBox?.height ?? 0,
      frameBackgroundImage,
    };
  });

  expect(gridCoverage.frameBackgroundImage).not.toContain("linear-gradient");
  expect(gridCoverage.viewBoxWidth).toBeGreaterThan(0);
  expect(gridCoverage.viewBoxHeight).toBeGreaterThan(0);
  expect(gridCoverage.gridLeft).toBeLessThanOrEqual(gridCoverage.frameLeft + 1);
  expect(gridCoverage.gridRight).toBeGreaterThanOrEqual(gridCoverage.frameRight - 1);
  expect(gridCoverage.gridLeft).toBeLessThanOrEqual(gridCoverage.canvasLeft + 1);
  expect(gridCoverage.gridRight).toBeGreaterThanOrEqual(gridCoverage.canvasRight - 1);
});

test("パネル幅は隣接パネルの最小幅を超えても上限なく伸ばせる", async ({ page }) => {
  const propertyBefore = await page.getByTestId("property-pane").boundingBox();
  const canvasBefore = await page.getByTestId("canvas-frame").boundingBox();
  const handle = await page.getByTestId("resize-property-canvas").boundingBox();

  expect(propertyBefore).not.toBeNull();
  expect(canvasBefore).not.toBeNull();
  expect(handle).not.toBeNull();

  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 + 560, handle!.y + handle!.height / 2);
  await page.mouse.up();

  const propertyAfter = await page.getByTestId("property-pane").boundingBox();
  const canvasAfter = await page.getByTestId("canvas-frame").boundingBox();

  expect(propertyAfter).not.toBeNull();
  expect(canvasAfter).not.toBeNull();
  expect(propertyAfter!.width).toBeGreaterThanOrEqual(219);
  expect(propertyAfter!.width).toBeLessThanOrEqual(222);
  expect(canvasAfter!.width).toBeGreaterThan(canvasBefore!.width + 520);
});

test("パネル幅リセットボタンで各パネル幅を既定値に戻せる", async ({ page }) => {
  await page.getByTestId("reset-panel-widths").click();
  await expect.poll(async () => {
    const current = await page.getByTestId("property-pane").boundingBox();
    return Math.round(current?.width ?? 0);
  }).toBe(276);

  const propertyBefore = await page.getByTestId("property-pane").boundingBox();
  const canvasBefore = await page.getByTestId("canvas-frame").boundingBox();
  const handle = await page.getByTestId("resize-property-canvas").boundingBox();

  expect(propertyBefore).not.toBeNull();
  expect(canvasBefore).not.toBeNull();
  expect(handle).not.toBeNull();

  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 - 140, handle!.y + handle!.height / 2);
  await page.mouse.up();

  await expect.poll(async () => {
    const current = await page.getByTestId("property-pane").boundingBox();
    return Math.round(current?.width ?? 0);
  }).toBeGreaterThan(Math.round(propertyBefore!.width + 45));

  await page.getByTestId("reset-panel-widths").click();

  await expect.poll(async () => {
    const current = await page.getByTestId("property-pane").boundingBox();
    return Math.round(current?.width ?? 0);
  }).toBe(Math.round(propertyBefore!.width));
  await expect.poll(async () => {
    const current = await page.getByTestId("canvas-frame").boundingBox();
    return Math.round(current?.width ?? 0);
  }).toBe(Math.round(canvasBefore!.width));
});
