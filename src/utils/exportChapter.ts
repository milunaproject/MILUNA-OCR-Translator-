import type { AppSettings, OcrBubbleBlock, QueueImageItem } from '../types/miluna.ts';

export type ExportTextMode = 'translation' | 'ocr';

export function getVisibleBlocksForSettings(
  blocks: OcrBubbleBlock[],
  settings: Pick<AppSettings, 'sfxEnabled' | 'legendVisibility'>
): OcrBubbleBlock[] {
  return blocks.filter((blk) => {
    if (blk.category === 'sfx' && !settings.sfxEnabled) return false;
    return settings.legendVisibility[blk.category];
  });
}

export function formatBlocksWithLegend(
  blocks: OcrBubbleBlock[],
  settings: Pick<AppSettings, 'legendSymbols'>,
  mode: ExportTextMode,
  options?: { includeLegendSymbols?: boolean }
): string {
  if (blocks.length === 0) return '';
  const includeLegend = options?.includeLegendSymbols !== false;
  return blocks
    .map((blk) => {
      const symbol = settings.legendSymbols[blk.category] || '()';
      const content =
        mode === 'translation'
          ? blk.translatedText.trim() || `[Belum diterjemahkan] ${blk.ocrText.trim()}`
          : blk.ocrText.trim();
      return includeLegend ? `${symbol} : ${content}` : content;
    })
    .join('\n');
}

export function buildChapterExportText(params: {
  queue: QueueImageItem[];
  settings: Pick<AppSettings, 'sfxEnabled' | 'legendVisibility' | 'legendSymbols'>;
  mode: ExportTextMode;
  includePageHeaders?: boolean;
  includeLegendSymbols?: boolean;
}): { text: string; pageCount: number; blockCount: number } {
  const sections: string[] = [];
  let pageCount = 0;
  let blockCount = 0;
  const showHeaders = params.includePageHeaders !== false;
  const includeLegendSymbols = params.includeLegendSymbols !== false;

  params.queue.forEach((item, index) => {
    if (item.status !== 'done') return;
    const visible = getVisibleBlocksForSettings(item.blocks, params.settings);
    if (visible.length === 0) return;

    if (params.mode === 'translation') {
      const hasAnyTranslation = visible.some((b) => b.translatedText.trim().length > 0);
      if (!hasAnyTranslation) return;
    }

    const formatted = formatBlocksWithLegend(visible, params.settings, params.mode, {
      includeLegendSymbols,
    });
    if (!formatted) return;

    pageCount += 1;
    blockCount += visible.length;
    const pageLabel = String(index + 1).padStart(2, '0');
    sections.push(
      showHeaders
        ? `=== Halaman ${pageLabel} · ${item.fileName} ===\n${formatted}`
        : formatted
    );
  });

  return {
    text: sections.join('\n\n'),
    pageCount,
    blockCount,
  };
}

export function triggerTxtFileDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
