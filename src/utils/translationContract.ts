import {
  KOREAN_HONORIFIC_OPTIONS,
  LANGUAGE_NUANCE_OPTIONS,
  PRONOUN_STYLE_OPTIONS,
  TRANSLATION_STYLE_OPTIONS,
} from '../constants/translationDefaults.ts';
import type {
  BubbleCategory,
  ComicType,
  GlossaryEntry,
  OcrBubbleBlock,
  SourceLanguage,
} from '../types/miluna.ts';
import type {
  ProjectTranslationConfig,
  ResolvedGlossaryTerm,
} from '../types/translation.ts';

export interface TranslationInputItem {
  bubbleId: string;
  readingOrder: number;
  category: BubbleCategory;
  panelId: string | null;
  ocrText: string;
}

export interface TranslationOutputItem {
  bubbleId: string;
  translatedText: string;
}

export interface PreviousPageContextItem {
  category: BubbleCategory;
  ocrText: string;
  translatedText: string;
}

export type PromptGlossaryItem = GlossaryEntry | ResolvedGlossaryTerm;

export function buildIndonesianTranslationPrompt(params: {
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  naturalness?: 'natural' | 'formal_ringan';
  styleConfig?: Partial<ProjectTranslationConfig>;
  sfxEnabled: boolean;
  glossary?: PromptGlossaryItem[];
  previousPageContext?: PreviousPageContextItem[];
  items: TranslationInputItem[];
}): string {
  const sourceDesc =
    params.sourceLanguage === 'ko'
      ? 'Korea'
      : params.sourceLanguage === 'en'
        ? 'Inggris'
        : 'Korea dan/atau Inggris';

  const cfg = params.styleConfig;

  // 1. Gaya Terjemahan Indonesia
  const effectiveStyleId =
    cfg?.translationStyle ??
    (params.naturalness === 'formal_ringan' ? 'dewasa_serius' : 'natural');

  let styleInstruction = '';
  if (effectiveStyleId === 'custom' && cfg?.customTranslationStyleDesc?.trim()) {
    styleInstruction = `Gaya Terjemahan Khusus: ${cfg.customTranslationStyleDesc.trim()}`;
  } else {
    const matchedStyle = TRANSLATION_STYLE_OPTIONS.find((s) => s.id === effectiveStyleId);
    styleInstruction = matchedStyle
      ? `Gaya Terjemahan (${matchedStyle.label}): ${matchedStyle.description}`
      : 'Gaya Terjemahan: Gunakan Bahasa Indonesia yang natural, mengalir seperti percakapan manusia, tidak kaku, dan tidak berlebihan memakai bahasa gaul.';
  }

  // 2. Gaya Kata Ganti
  let pronounInstruction = '';
  if (cfg?.pronounStyle) {
    if (cfg.pronounStyle === 'custom' && cfg.customPronouns?.trim()) {
      pronounInstruction = `Kata Ganti Dialog: Gunakan pasangan kata ganti "${cfg.customPronouns.trim()}" secara konsisten sesuai hubungan antarkarakter.`;
    } else {
      const matchedPronoun = PRONOUN_STYLE_OPTIONS.find((p) => p.id === cfg.pronounStyle);
      if (matchedPronoun) {
        pronounInstruction = `Kata Ganti Dialog (${matchedPronoun.label}): ${matchedPronoun.description}`;
      }
    }
  }

  // 3. Panggilan Korea
  let honorificInstruction = '';
  if (cfg?.koreanHonorificMode) {
    if (cfg.koreanHonorificMode === 'pertahankan') {
      honorificInstruction =
        'Panggilan Korea: PERTAHANKAN seluruh panggilan Korea asli (seperti Oppa, Hyung, Noona, Unnie, Sunbae, Nim, dll.) apa adanya dan JANGAN diterjemahkan atau diubah.';
    } else if (cfg.koreanHonorificMode === 'custom') {
      const pairs = (cfg.koreanHonorificMappings ?? [])
        .map((m) => ({ term: m.term.trim(), equivalent: m.equivalent.trim() }))
        .filter((m) => m.term && m.equivalent);
      const pairList =
        pairs.length > 0
          ? pairs.map((m) => `"${m.term}" -> "${m.equivalent}"`).join(', ')
          : 'Oppa -> Kak, Hyung -> Kak, Sunbae -> Senior, Noona -> Kak';
      honorificInstruction = `Panggilan Korea (Padanan Custom): Gunakan padanan khusus berikut (${pairList}) sambil tetap memperhatikan usia, gender, hubungan antarkarakter, kedekatan, situasi percakapan, dan kebiasaan panggilan cerita.`;
    } else {
      honorificInstruction =
        'Panggilan Korea (Sesuai Konteks): Jangan menerjemahkan panggilan Korea secara otomatis/buta. Pertimbangkan usia karakter, gender karakter, hubungan antarkarakter, tingkat kedekatan, situasi percakapan, serta kebiasaan panggilan dalam cerita sebelum menentukan padanan Bahasa Indonesia yang paling pas.';
    }
  }

  // 4. Nuansa Bahasa
  let nuanceInstruction = '';
  if (cfg?.languageNuance) {
    if (cfg.languageNuance === 'custom' && cfg.customLanguageNuance?.trim()) {
      nuanceInstruction = `Nuansa Bahasa: ${cfg.customLanguageNuance.trim()}`;
    } else {
      const matchedNuance = LANGUAGE_NUANCE_OPTIONS.find((n) => n.id === cfg.languageNuance);
      if (matchedNuance) {
        nuanceInstruction = `Nuansa Bahasa (${matchedNuance.label}): ${matchedNuance.description}`;
      }
    }
  }

  // 5. Instruksi Tambahan Pengguna
  const extraInstruction =
    cfg?.additionalInstructions?.trim()
      ? `Instruksi Tambahan Pengguna: ${cfg.additionalInstructions.trim()}`
      : '';

  // 6. Konteks Antarchapter (aktif hanya jika ON untuk Project ini)
  const chapterContextBlock =
    cfg?.chapterContextEnabled && cfg.chapterContextSummary?.trim()
      ? [
          '',
          'KONTEKS ANTARCHAPTER (gunakan untuk menjaga kesinambungan hubungan tokoh, panggilan, istilah, & alur cerita dari chapter sebelumnya):',
          cfg.chapterContextSummary.trim(),
        ].join('\n')
      : '';

  // 7. SFX rule
  const sfxRule = params.sfxEnabled
    ? 'Untuk blok berkategori "sfx", terjemahkan atau adaptasikan bunyi efek suara secara ringkas dan wajar dalam Bahasa Indonesia.'
    : 'Blok SFX sudah dikecualikan. Jangan menambahkan SFX baru.';

  // 8. Standar Kualitas Terjemahan MILUNA
  const qualityStandard = [
    'STANDAR KUALITAS TERJEMAHAN MILUNA:',
    '- Prioritaskan akurasi makna teks Korea/Inggris dan hasil Bahasa Indonesia yang alami.',
    '- Jaga konsistensi karakter, panggilan, istilah, emosi, suasana dialog, dan kesesuaian hubungan antarkarakter.',
    '- DILARANG mengarang informasi atau menambah cerita yang tidak ada pada teks asli.',
  ].join('\n');

  // 9. Glosarium Prioritas (Project+Genre > Project > Genre > KHUSUS SEMUA)
  const cleanGlossary = (params.glossary ?? [])
    .map((entry) => ({
      sourceTerm: entry.sourceTerm.trim(),
      targetTerm: entry.targetTerm.trim(),
      notes: 'notes' in entry && typeof entry.notes === 'string' ? entry.notes.trim() : '',
    }))
    .filter((entry) => entry.sourceTerm.length > 0 && entry.targetTerm.length > 0);

  const glossaryBlock =
    cleanGlossary.length > 0
      ? [
          '',
          'GLOSARIUM ISTILAH WAJIB (sudah diurutkan sesuai prioritas Project/Genre; gunakan padanan berikut secara konsisten jika sesuai konteks):',
          ...cleanGlossary.map((g) =>
            g.notes
              ? `- "${g.sourceTerm}" -> "${g.targetTerm}" (Konteks: ${g.notes})`
              : `- "${g.sourceTerm}" -> "${g.targetTerm}"`
          ),
        ].join('\n')
      : '';

  const cleanPrevContext = (params.previousPageContext ?? [])
    .map((item) => ({
      category: item.category,
      ocrText: item.ocrText.trim(),
      translatedText: item.translatedText.trim(),
    }))
    .filter((item) => item.ocrText.length > 0 && item.translatedText.length > 0)
    .slice(-12);

  const prevContextBlock =
    cleanPrevContext.length > 0
      ? [
          '',
          'KONTEKS HALAMAN SEBELUMNYA (HANYA sebagai referensi kesinambungan kalimat, kata ganti, panggilan, dan nada bicara dari halaman sebelumnya—JANGAN terjemahkan ulang):',
          ...cleanPrevContext.map(
            (ctx, idx) => `${idx + 1}. [${ctx.category}] "${ctx.ocrText}" -> "${ctx.translatedText}"`
          ),
        ].join('\n')
      : '';

  const serializedItems = JSON.stringify(
    params.items.map((item) => ({
      bubbleId: item.bubbleId,
      readingOrder: item.readingOrder,
      category: item.category,
      panelId: item.panelId,
      text: item.ocrText,
    }))
  );

  return [
    `Terjemahkan daftar dialog/teks komik (${params.comicType === 'manga' ? 'Manga' : 'Manhwa'}) dari bahasa ${sourceDesc} ke Bahasa Indonesia.`,
    qualityStandard,
    styleInstruction,
    pronounInstruction,
    honorificInstruction,
    nuanceInstruction,
    extraInstruction,
    sfxRule,
    chapterContextBlock,
    glossaryBlock,
    prevContextBlock,
    '',
    'ATURAN KETAT PEMETAAN BALON (WAJIB DIPATUHI):',
    '1. Setiap objek pada input memiliki "bubbleId" unik. Kembalikan TEPAT SATU terjemahan untuk setiap "bubbleId".',
    '2. DILARANG memecah satu balon menjadi beberapa item terjemahan.',
    '3. DILARANG menggabungkan dua balon berbeda menjadi satu terjemahan.',
    '4. Jangan sertakan simbol legenda (seperti (), [], //, ") di dalam hasil "translatedText"; kembalikan teks terjemahannya saja.',
    '',
    'Input JSON berurutan sesuai alur baca:',
    serializedItems,
    '',
    'Keluarkan HANYA JSON valid dengan format:',
    '{"translations":[{"bubbleId":"...","translatedText":"..."}]}',
  ]
    .filter((line, idx, arr) => Boolean(line) && !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export function selectTranslatableBlocks(
  blocks: OcrBubbleBlock[],
  sfxEnabled: boolean
): TranslationInputItem[] {
  return blocks
    .filter((blk) => {
      if (!sfxEnabled && blk.category === 'sfx') return false;
      return blk.ocrText.trim().length > 0;
    })
    .map((blk, idx) => ({
      bubbleId: blk.bubbleId || blk.id,
      readingOrder: blk.readingOrder || idx + 1,
      category: blk.category,
      panelId: blk.panelId ?? null,
      ocrText: blk.ocrText.trim(),
    }));
}

export function parseAndValidateTranslationResponse(
  rawJson: unknown,
  expectedItems: TranslationInputItem[]
): { ok: true; translations: Map<string, string> } | { ok: false; errorMessage: string } {
  const obj = (rawJson && typeof rawJson === 'object' ? rawJson : {}) as Record<string, unknown>;
  const rawList = Array.isArray(obj.translations) ? obj.translations : null;

  if (!rawList) {
    return {
      ok: false,
      errorMessage: 'Model tidak mengembalikan daftar "translations" dalam format JSON yang diharapkan.',
    };
  }

  const byId = new Map<string, string>();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const bubbleId = typeof item.bubbleId === 'string' ? item.bubbleId.trim() : '';
    const translatedText =
      typeof item.translatedText === 'string' ? item.translatedText.trim() : '';
    if (bubbleId && translatedText && !byId.has(bubbleId)) {
      byId.set(bubbleId, translatedText);
    }
  }

  const allFoundById = expectedItems.every((exp) => byId.has(exp.bubbleId));
  if (!allFoundById) {
    if (rawList.length === expectedItems.length) {
      const positionalMap = new Map<string, string>();
      let validAll = true;
      for (let i = 0; i < expectedItems.length; i++) {
        const entry = rawList[i] as Record<string, unknown> | undefined;
        const txt =
          entry && typeof entry.translatedText === 'string'
            ? entry.translatedText.trim()
            : '';
        if (!txt) {
          validAll = false;
          break;
        }
        positionalMap.set(expectedItems[i].bubbleId, txt);
      }
      if (validAll) {
        return { ok: true, translations: positionalMap };
      }
    }

    return {
      ok: false,
      errorMessage:
        'Sebagian balon percakapan tidak memiliki hasil terjemahan yang lengkap. Silakan coba terjemahkan ulang.',
    };
  }

  return { ok: true, translations: byId };
}

export function buildChapterSummaryPrompt(params: {
  projectName: string;
  existingSummary?: string;
  dialogues: string[];
}): string {
  const existing = params.existingSummary?.trim();
  const dialogueLines = params.dialogues
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 180)
    .join('\n');

  return [
    `Buat ringkasan konteks antarchapter yang ringkas, padat, dan faktual dalam Bahasa Indonesia untuk komik Project "${params.projectName}".`,
    'Fokus hanya pada hal yang penting untuk menjaga konsistensi terjemahan di chapter berikutnya:',
    '1. Nama tokoh dan panggilan/kata ganti yang digunakan antartokoh.',
    '2. Hubungan antartokoh, tingkat keakraban, dan perubahan suasana emosi.',
    '3. Peristiwa atau konflik utama yang terjadi.',
    'DILARANG mengarang detail yang tidak tertulis di dialog.',
    existing ? `\nRingkasan konteks sebelumnya:\n${existing}` : '',
    `\nCuplikan dialog chapter terbaru:\n${dialogueLines}`,
    '\nKeluarkan HANYA JSON valid dengan format:',
    '{"summary":"..."}',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseChapterSummaryResponse(rawJson: unknown): string | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const obj = rawJson as Record<string, unknown>;
  if (typeof obj.summary !== 'string') return null;
  const cleaned = obj.summary.trim().slice(0, 2000);
  return cleaned || null;
}
