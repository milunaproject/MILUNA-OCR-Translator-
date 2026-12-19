import {
  mapDetectedTypeToLegendCategory,
  type DetectedPanel,
  type NormalizedBoundingBox,
  type NormalizedOcrBlock,
  type NormalizedPoint,
  type PageDetectionLayout,
  type RawDetectedTextRegion,
} from '../types/detection.ts';
import type { ComicType } from '../types/miluna.ts';

interface SpatialRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  area: number;
}

interface SortableItem<T> {
  payload: T;
  rect: SpatialRect;
  zIndex: number;
  parentId?: string | null;
  itemId?: string;
}

function clampCoord(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1000, n));
}

export function normalizeBoundingBox(bbox: NormalizedBoundingBox): NormalizedBoundingBox {
  const x = clampCoord(bbox.x);
  const y = clampCoord(bbox.y);
  const width = Math.max(0, Math.min(1000 - x, bbox.width));
  const height = Math.max(0, Math.min(1000 - y, bbox.height));
  return { x, y, width, height };
}

export function getRectFromGeometry(
  bbox?: NormalizedBoundingBox,
  polygon?: NormalizedPoint[]
): SpatialRect {
  if (polygon && polygon.length >= 3) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of polygon) {
      const px = clampCoord(pt.x);
      const py = clampCoord(pt.y);
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    return {
      minX,
      minY,
      maxX,
      maxY,
      centerX: minX + width / 2,
      centerY: minY + height / 2,
      width,
      height,
      area: width * height,
    };
  }

  const safe = bbox
    ? normalizeBoundingBox(bbox)
    : { x: 0, y: 0, width: 1000, height: 1000 };
  const width = Math.max(1, safe.width);
  const height = Math.max(1, safe.height);
  return {
    minX: safe.x,
    minY: safe.y,
    maxX: safe.x + width,
    maxY: safe.y + height,
    centerX: safe.x + width / 2,
    centerY: safe.y + height / 2,
    width,
    height,
    area: width * height,
  };
}

export function isPointInPolygon(point: NormalizedPoint, polygon: NormalizedPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function computeIntersectionArea(a: SpatialRect, b: SpatialRect): number {
  const ix1 = Math.max(a.minX, b.minX);
  const iy1 = Math.max(a.minY, b.minY);
  const ix2 = Math.min(a.maxX, b.maxX);
  const iy2 = Math.min(a.maxY, b.maxY);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  return (ix2 - ix1) * (iy2 - iy1);
}

/**
 * Merges multi-line text inside a single speech bubble without ever combining
 * separate speech bubbles.
 */
export function mergeBubbleLines(lines?: string[], fallbackText?: string): string {
  if (lines && lines.length > 0) {
    return lines
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return (fallbackText ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Consolidates raw text detections while enforcing:
 * 1) Regions sharing the same bubbleId stay in ONE block (multi-line/multi-sentence safe).
 * 2) Regions with different bubbleIds NEVER merge.
 * 3) SFX regions are excluded immediately when sfxEnabled is false.
 * 4) Confidence is preserved ONLY if genuinely provided by the OCR engine.
 */
export function consolidateDetectedRegions(
  regions: RawDetectedTextRegion[],
  sfxEnabled: boolean
): NormalizedOcrBlock[] {
  const filtered = sfxEnabled
    ? regions
    : regions.filter((region) => region.detectedType !== 'sfx');

  const byBubbleId = new Map<string, RawDetectedTextRegion[]>();
  for (const region of filtered) {
    const key = region.bubbleId.trim();
    const list = byBubbleId.get(key);
    if (list) {
      list.push(region);
    } else {
      byBubbleId.set(key, [region]);
    }
  }

  const blocks: NormalizedOcrBlock[] = [];
  let seq = 1;

  for (const [bubbleId, group] of byBubbleId.entries()) {
    const primary = group[0];
    const combinedLines: string[] = [];
    for (const part of group) {
      const partText = mergeBubbleLines(part.textLines, part.ocrText);
      if (partText) {
        combinedLines.push(partText);
      }
    }

    const ocrText = combinedLines.join(' ').replace(/\s+/g, ' ').trim();

    // Only keep genuine numeric confidence if provided
    const confidences = group
      .map((g) => g.confidence)
      .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
    const genuineConfidence =
      confidences.length > 0
        ? confidences.reduce((sum, val) => sum + val, 0) / confidences.length
        : undefined;

    const block: NormalizedOcrBlock = {
      id: bubbleId,
      panelId: primary.panelId ?? null,
      bubbleId,
      order: seq,
      readingOrder: seq,
      detectedType: primary.detectedType,
      category: mapDetectedTypeToLegendCategory(primary.detectedType),
      bbox: primary.bbox ? normalizeBoundingBox(primary.bbox) : undefined,
      polygon: primary.polygon,
      ocrText,
      translatedText: '',
      ...(genuineConfidence !== undefined ? { confidence: genuineConfidence } : {}),
    };
    seq += 1;
    blocks.push(block);
  }

  return blocks;
}

/**
 * Matches bubbles without an explicit panelId to their enclosing/most-overlapping panel.
 * Narration/text outside panels keeps panelId = null so it floats in visual order.
 */
export function assignBlocksToPanels(
  blocks: NormalizedOcrBlock[],
  panels: DetectedPanel[]
): NormalizedOcrBlock[] {
  if (panels.length === 0) return blocks;

  const panelMap = new Map(panels.map((p) => [p.panelId, p]));
  const panelRects = panels.map((p) => ({
    panel: p,
    rect: getRectFromGeometry(p.bbox, p.polygon),
  }));

  return blocks.map((block) => {
    if (block.panelId && panelMap.has(block.panelId)) {
      return block;
    }

    // Narration explicitly tagged as outside stays outside unless inside a panel
    if (block.detectedType === 'narration_outside' && block.panelId === null && !block.bbox) {
      return block;
    }

    if (!block.bbox && !block.polygon) {
      return block;
    }

    const blockRect = getRectFromGeometry(block.bbox, block.polygon);
    const center: NormalizedPoint = { x: blockRect.centerX, y: blockRect.centerY };

    // 1. Check exact polygon or bbox containment (prefer higher zIndex / smaller nested panel)
    const containing = panelRects
      .filter(({ panel, rect }) => {
        if (panel.polygon && panel.polygon.length >= 3) {
          return isPointInPolygon(center, panel.polygon);
        }
        return (
          center.x >= rect.minX &&
          center.x <= rect.maxX &&
          center.y >= rect.minY &&
          center.y <= rect.maxY
        );
      })
      .sort((a, b) => {
        const zDiff = (b.panel.zIndex ?? 0) - (a.panel.zIndex ?? 0);
        if (zDiff !== 0) return zDiff;
        return a.rect.area - b.rect.area;
      });

    if (containing.length > 0) {
      // Keep narration_outside detached only if it sits clearly outside panel bounds
      if (block.detectedType === 'narration_outside' && block.panelId === null) {
        const bestOverlap =
          computeIntersectionArea(blockRect, containing[0].rect) / blockRect.area;
        if (bestOverlap < 0.45) {
          return { ...block, panelId: null };
        }
      }
      return { ...block, panelId: containing[0].panel.panelId };
    }

    // 2. Fallback: partial overlap >= 50%
    let bestPanelId: string | null = null;
    let bestRatio = 0;
    for (const { panel, rect } of panelRects) {
      const ratio = computeIntersectionArea(blockRect, rect) / blockRect.area;
      if (ratio >= 0.5 && ratio > bestRatio) {
        bestRatio = ratio;
        bestPanelId = panel.panelId;
      }
    }

    return { ...block, panelId: bestPanelId };
  });
}

function verticalOverlapRatio(a: SpatialRect, b: SpatialRect): number {
  const overlap = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  return overlap / Math.max(1, Math.min(a.height, b.height));
}

function findHorizontalCut<T>(
  items: SortableItem<T>[],
  tolerance: number
): [SortableItem<T>[], SortableItem<T>[]] | null {
  if (items.length < 2) return null;
  const sorted = [...items].sort((a, b) => a.rect.centerY - b.rect.centerY);

  for (let i = 1; i < sorted.length; i++) {
    const upper = sorted.slice(0, i);
    const lower = sorted.slice(i);
    const upperMaxY = Math.max(...upper.map((u) => u.rect.maxY));
    const lowerMinY = Math.min(...lower.map((l) => l.rect.minY));

    if (upperMaxY <= lowerMinY + tolerance) {
      const upperMaxCenterY = Math.max(...upper.map((u) => u.rect.centerY));
      const lowerMinCenterY = Math.min(...lower.map((l) => l.rect.centerY));
      if (upperMaxCenterY < lowerMinCenterY) {
        return [upper, lower];
      }
    }
  }
  return null;
}

function findVerticalCut<T>(
  items: SortableItem<T>[],
  tolerance: number
): [SortableItem<T>[], SortableItem<T>[]] | null {
  if (items.length < 2) return null;
  // Sort left-to-right by centerX so [leftGroup, rightGroup] splits cleanly
  const sorted = [...items].sort((a, b) => a.rect.centerX - b.rect.centerX);

  for (let i = 1; i < sorted.length; i++) {
    const left = sorted.slice(0, i);
    const right = sorted.slice(i);
    const leftMaxX = Math.max(...left.map((l) => l.rect.maxX));
    const rightMinX = Math.min(...right.map((r) => r.rect.minX));

    if (leftMaxX <= rightMinX + tolerance) {
      const leftMaxCenterX = Math.max(...left.map((l) => l.rect.centerX));
      const rightMinCenterX = Math.min(...right.map((r) => r.rect.centerX));
      if (leftMaxCenterX < rightMinCenterX) {
        return [left, right];
      }
    }
  }
  return null;
}

function sortManhwaItems<T>(items: SortableItem<T>[]): SortableItem<T>[] {
  return [...items].sort((a, b) => {
    const overlapY = verticalOverlapRatio(a.rect, b.rect);
    // Side-by-side panels/bubbles in the same horizontal band read Left-to-Right in Manhwa
    if (overlapY >= 0.55) {
      const xDiff = a.rect.centerX - b.rect.centerX;
      if (Math.abs(xDiff) > 15) return xDiff;
    }
    const yDiff = a.rect.minY - b.rect.minY;
    if (Math.abs(yDiff) > 8) return yDiff;
    return a.rect.minX - b.rect.minX;
  });
}

/**
 * Recursive spatial partitioning (XY-cut with overlap-aware fallback) for Japanese Manga:
 * - Top-to-Bottom across distinct horizontal bands
 * - Right-to-Left across distinct vertical columns (handles tall right panels next to stacked left panels)
 * - Overlapping/inset/irregular panels handled cleanly without naive global X-reversal
 */
function sortMangaItems<T>(items: SortableItem<T>[]): SortableItem<T>[] {
  if (items.length <= 1) return items;

  // 1. Strict horizontal cut (Upper band -> Lower band)
  const strictH = findHorizontalCut(items, 0);
  if (strictH) {
    return [...sortMangaItems(strictH[0]), ...sortMangaItems(strictH[1])];
  }

  // 2. Strict vertical cut (Right group -> Left group for Manga!)
  const strictV = findVerticalCut(items, 0);
  if (strictV) {
    return [...sortMangaItems(strictV[1]), ...sortMangaItems(strictV[0])];
  }

  // 3. Soft horizontal cut (allows minor hand-drawn bleed up to 24 normalized units)
  const softH = findHorizontalCut(items, 24);
  if (softH) {
    return [...sortMangaItems(softH[0]), ...sortMangaItems(softH[1])];
  }

  // 4. Soft vertical cut (Right -> Left with minor border bleed tolerance)
  const softV = findVerticalCut(items, 24);
  if (softV) {
    return [...sortMangaItems(softV[1]), ...sortMangaItems(softV[0])];
  }

  // 5. Fallback for heavily overlapping, nested/inset, or diagonal irregular shapes
  return [...items].sort((a, b) => {
    // Handle parent/inset relationship: enclosing background panel comes first
    if (a.itemId && b.parentId === a.itemId) return -1;
    if (b.itemId && a.parentId === b.itemId) return 1;

    const overlapArea = computeIntersectionArea(a.rect, b.rect);
    const aContainedInB = overlapArea / a.rect.area > 0.75 && b.rect.area > a.rect.area * 1.4;
    const bContainedInA = overlapArea / b.rect.area > 0.75 && a.rect.area > b.rect.area * 1.4;
    if (bContainedInA) return -1;
    if (aContainedInB) return 1;

    const overlapY = verticalOverlapRatio(a.rect, b.rect);
    if (overlapY >= 0.35) {
      // Same vertical band -> Manga reads Right-to-Left
      const rightEdgeDiff = b.rect.maxX - a.rect.maxX;
      if (Math.abs(rightEdgeDiff) > 12) return rightEdgeDiff;
      const centerXDiff = b.rect.centerX - a.rect.centerX;
      if (Math.abs(centerXDiff) > 8) return centerXDiff;
    }

    const topDiff = a.rect.minY - b.rect.minY;
    if (Math.abs(topDiff) > 8) return topDiff;

    const zDiff = a.zIndex - b.zIndex;
    if (zDiff !== 0) return zDiff;

    return b.rect.maxX - a.rect.maxX;
  });
}

function sortByComicType<T>(items: SortableItem<T>[], comicType: ComicType): SortableItem<T>[] {
  return comicType === 'manga' ? sortMangaItems(items) : sortManhwaItems(items);
}

/**
 * Computes full reading order for panels, speech bubbles inside each panel,
 * and floating narration/SFX outside panels according to Manhwa or Manga rules.
 */
export function buildOrderedPageLayout(params: {
  comicType: ComicType;
  sfxEnabled: boolean;
  panels: DetectedPanel[];
  regions: RawDetectedTextRegion[];
}): PageDetectionLayout {
  const { comicType, sfxEnabled, panels, regions } = params;

  const consolidated = consolidateDetectedRegions(regions, sfxEnabled);
  const assigned = assignBlocksToPanels(consolidated, panels);

  // Group blocks by panelId
  const blocksByPanel = new Map<string, NormalizedOcrBlock[]>();
  const floatingBlocks: NormalizedOcrBlock[] = [];

  for (const block of assigned) {
    if (block.panelId) {
      const list = blocksByPanel.get(block.panelId);
      if (list) {
        list.push(block);
      } else {
        blocksByPanel.set(block.panelId, [block]);
      }
    } else {
      floatingBlocks.push(block);
    }
  }

  // Sort panels deterministically
  const sortablePanels: Array<SortableItem<{ kind: 'panel'; panel: DetectedPanel }>> =
    panels.map((panel) => ({
      payload: { kind: 'panel', panel },
      rect: getRectFromGeometry(panel.bbox, panel.polygon),
      zIndex: panel.zIndex ?? 0,
      parentId: panel.parentPanelId ?? null,
      itemId: panel.panelId,
    }));

  const orderedPanelsOnly = sortByComicType(sortablePanels, comicType).map((entry, idx) => ({
    ...entry.payload.panel,
    readingOrder: idx + 1,
  }));

  // Interleave floating outside-panel blocks with panels in visual reading flow
  type FlowItem =
    | { kind: 'panel'; panel: DetectedPanel }
    | { kind: 'floating'; block: NormalizedOcrBlock };

  const flowItems: Array<SortableItem<FlowItem>> = [
    ...orderedPanelsOnly.map((panel) => ({
      payload: { kind: 'panel', panel } as FlowItem,
      rect: getRectFromGeometry(panel.bbox, panel.polygon),
      zIndex: panel.zIndex ?? 0,
      parentId: panel.parentPanelId ?? null,
      itemId: panel.panelId,
    })),
    ...floatingBlocks.map((block, idx) => ({
      payload: { kind: 'floating', block } as FlowItem,
      rect: getRectFromGeometry(block.bbox, block.polygon),
      zIndex: 100 + idx,
      parentId: null,
      itemId: block.bubbleId,
    })),
  ];

  const orderedFlow = sortByComicType(flowItems, comicType);

  const orderedBlocks: NormalizedOcrBlock[] = [];
  let readingSeq = 1;

  for (const flowEntry of orderedFlow) {
    if (flowEntry.payload.kind === 'floating') {
      const blk = flowEntry.payload.block;
      orderedBlocks.push({
        ...blk,
        order: readingSeq,
        readingOrder: readingSeq,
      });
      readingSeq += 1;
      continue;
    }

    const panel = flowEntry.payload.panel;
    const panelBlocks = blocksByPanel.get(panel.panelId) ?? [];
    if (panelBlocks.length === 0) continue;

    const sortableBubbles: Array<SortableItem<NormalizedOcrBlock>> = panelBlocks.map(
      (blk, idx) => ({
        payload: blk,
        rect: getRectFromGeometry(blk.bbox, blk.polygon),
        zIndex: idx,
        parentId: null,
        itemId: blk.bubbleId,
      })
    );

    const sortedBubbles = sortByComicType(sortableBubbles, comicType);
    for (const sorted of sortedBubbles) {
      orderedBlocks.push({
        ...sorted.payload,
        panelId: panel.panelId,
        order: readingSeq,
        readingOrder: readingSeq,
      });
      readingSeq += 1;
    }
  }

  return {
    comicType,
    sfxEnabled,
    panels: orderedPanelsOnly,
    blocks: orderedBlocks,
  };
}

/**
 * Applies SFX ON/OFF toggle cleanly onto already-detected blocks and re-indexes readingOrder.
 */
export function applySfxFilterToBlocks(
  blocks: NormalizedOcrBlock[],
  sfxEnabled: boolean
): NormalizedOcrBlock[] {
  const filtered = sfxEnabled
    ? blocks
    : blocks.filter((block) => block.detectedType !== 'sfx' && block.category !== 'sfx');

  return filtered.map((block, index) => ({
    ...block,
    order: index + 1,
    readingOrder: index + 1,
  }));
}
