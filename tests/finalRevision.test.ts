import assert from 'node:assert/strict';
import { SETTINGS_STORAGE_KEY } from '../src/constants/defaults.ts';
import {
  createDefaultProjectTranslationConfig,
  GENRE_CATEGORIES,
  GLOBAL_PROJECT_ID,
  SETTINGS_BACKUP_STORAGE_KEY,
  TRANSLATION_STORE_STORAGE_KEY,
} from '../src/constants/translationDefaults.ts';
import type { OcrBubbleBlock } from '../src/types/miluna.ts';
import type { ScopedGlossaryEntry, TranslationWorkspaceStore } from '../src/types/translation.ts';
import {
  buildChapterExportText,
  formatBlocksWithLegend,
  getVisibleBlocksForSettings,
} from '../src/utils/exportChapter.ts';
import {
  applyGlossaryImport,
  buildGlossaryJsonExport,
  countGlossaryTermsByGenre,
  parseAndValidateGlossaryImportJson,
  resolveEffectiveGlossary,
} from '../src/utils/glossaryEngine.ts';
import { buildIndonesianTranslationPrompt } from '../src/utils/translationContract.ts';
import { loadAndMigrateTranslationStore } from '../src/utils/translationStoreStorage.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Glossary Priority Resolution & Project Isolation
// ---------------------------------------------------------------------------
{
  const now = '2026-12-18T00:00:00.000Z';
  const entries: ScopedGlossaryEntry[] = [
    {
      id: 'g_global',
      scope: 'global',
      projectId: GLOBAL_PROJECT_ID,
      genreId: null,
      sourceTerm: 'Oppa',
      targetTerm: 'Kak (Global)',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'g_genre',
      scope: 'genre',
      projectId: null,
      genreId: 'office_romance',
      sourceTerm: 'Oppa',
      targetTerm: 'Mas (Genre)',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'g_proj',
      scope: 'project',
      projectId: 'proj_a',
      genreId: null,
      sourceTerm: 'Oppa',
      targetTerm: 'Abang (Project)',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'g_proj_genre',
      scope: 'project_genre',
      projectId: 'proj_a',
      genreId: 'office_romance',
      sourceTerm: 'Oppa',
      targetTerm: 'Mas Direktur (Project+Genre)',
      notes: 'Saat di kantor',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'g_other_proj',
      scope: 'project',
      projectId: 'proj_b',
      genreId: null,
      sourceTerm: 'Taejoon',
      targetTerm: 'Tuan Muda Taejoon (Project B Only)',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'g_global_only',
      scope: 'global',
      projectId: GLOBAL_PROJECT_ID,
      genreId: null,
      sourceTerm: 'Mana',
      targetTerm: 'Mana',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const resolvedA = resolveEffectiveGlossary({
    entries,
    activeProjectId: 'proj_a',
    activeGenreId: 'office_romance',
  });

  const oppaWinner = resolvedA.find((t) => t.sourceTerm === 'Oppa');
  assert.ok(oppaWinner);
  assert.equal(oppaWinner.targetTerm, 'Mas Direktur (Project+Genre)');
  assert.equal(oppaWinner.scope, 'project_genre');
  assert.equal(oppaWinner.notes, 'Saat di kantor');

  // Project B term must NEVER leak into Project A
  assert.equal(
    resolvedA.some((t) => t.sourceTerm === 'Taejoon'),
    false,
    'Project B terms must remain isolated from Project A'
  );

  // Global fallback works
  assert.equal(resolvedA.some((t) => t.sourceTerm === 'Mana'), true);

  // Without project_genre match, falls back to project -> genre -> global
  const resolvedAFantasy = resolveEffectiveGlossary({
    entries,
    activeProjectId: 'proj_a',
    activeGenreId: 'fantasy_romance',
  });
  assert.equal(
    resolvedAFantasy.find((t) => t.sourceTerm === 'Oppa')?.targetTerm,
    'Abang (Project)'
  );

  const resolvedBOther = resolveEffectiveGlossary({
    entries,
    activeProjectId: 'proj_b',
    activeGenreId: 'office_romance',
  });
  assert.equal(
    resolvedBOther.find((t) => t.sourceTerm === 'Oppa')?.targetTerm,
    'Mas (Genre)'
  );
  assert.equal(
    resolvedBOther.find((t) => t.sourceTerm === 'Taejoon')?.targetTerm,
    'Tuan Muda Taejoon (Project B Only)'
  );
}

// ---------------------------------------------------------------------------
// 2. Genre Term Counts Across All 7 Categories
// ---------------------------------------------------------------------------
{
  assert.equal(GENRE_CATEGORIES.length, 7);
  const now = '2026-12-18T00:00:00.000Z';
  const counts = countGlossaryTermsByGenre({
    activeProjectId: 'proj_1',
    entries: [
      {
        id: '1',
        scope: 'project_genre',
        projectId: 'proj_1',
        genreId: 'historical_romance',
        sourceTerm: 'Grand Duke',
        targetTerm: 'Adipati Agung',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: '2',
        scope: 'genre',
        projectId: null,
        genreId: 'historical_romance',
        sourceTerm: 'Lady',
        targetTerm: 'Nona',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: '3',
        scope: 'project_genre',
        projectId: 'proj_other',
        genreId: 'historical_romance',
        sourceTerm: 'Emperor',
        targetTerm: 'Kaisar',
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

  assert.equal(counts.historical_romance, 2);
  assert.equal(counts.romance_modern, 0);
  assert.equal(counts.adult_romance, 0);
  assert.equal(counts.thriller_psychological, 0);
}

// ---------------------------------------------------------------------------
// 3. JSON Export & Import Validation (Invalid Rejected, Skip vs Overwrite)
// ---------------------------------------------------------------------------
{
  const now = '2026-12-18T00:00:00.000Z';
  const store: TranslationWorkspaceStore = {
    schemaVersion: 2,
    activeProjectId: 'proj_1',
    projects: [
      {
        id: GLOBAL_PROJECT_ID,
        name: 'KHUSUS SEMUA',
        isGlobal: true,
        activeGenreId: 'romance_modern',
        translationConfig: createDefaultProjectTranslationConfig(),
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'proj_1',
        name: 'Komik Alpha',
        isGlobal: false,
        activeGenreId: 'office_romance',
        translationConfig: createDefaultProjectTranslationConfig({
          translationStyle: 'lembut_romantis',
          chapterContextEnabled: true,
          chapterContextSummary: 'Alpha arc 1',
        }),
        createdAt: now,
        updatedAt: now,
      },
    ],
    entries: [
      {
        id: 'e1',
        scope: 'project_genre',
        projectId: 'proj_1',
        genreId: 'office_romance',
        sourceTerm: '팀장님',
        targetTerm: 'Pak Ketua Tim',
        createdAt: now,
        updatedAt: now,
      },
    ],
  };

  const exported = buildGlossaryJsonExport(store, 'proj_1');
  assert.equal(exported.format, 'miluna-glossary-v2');
  assert.equal(exported.projects.length, 2);
  assert.equal(exported.entries[0]?.genreId, 'office_romance');

  // Invalid JSON syntax must fail safely
  const badSyntax = parseAndValidateGlossaryImportJson('{not-json', store);
  assert.equal(badSyntax.ok, false);

  // Missing entries array must fail safely
  const missingEntries = parseAndValidateGlossaryImportJson('{"projects":[]}', store);
  assert.equal(missingEntries.ok, false);

  // Valid import with 1 duplicate (different targetTerm) + 1 new entry
  const importPayload = JSON.stringify({
    format: 'miluna-glossary-v2',
    projects: [
      {
        id: 'proj_2',
        name: 'Komik Beta',
        activeGenreId: 'thriller_psychological',
      },
    ],
    entries: [
      {
        id: 'e1_dup',
        scope: 'project_genre',
        projectId: 'proj_1',
        genreId: 'office_romance',
        sourceTerm: '팀장님',
        targetTerm: 'Ketua Tim Lee',
      },
      {
        id: 'e2_new',
        scope: 'project_genre',
        projectId: 'proj_2',
        genreId: 'thriller_psychological',
        sourceTerm: '용의자',
        targetTerm: 'Tersangka',
      },
    ],
  });

  const parsedValid = parseAndValidateGlossaryImportJson(importPayload, store);
  assert.equal(parsedValid.ok, true);
  if (parsedValid.ok) {
    assert.equal(parsedValid.data.duplicateEntryCount, 1);
    assert.equal(parsedValid.data.newEntryCount, 1);

    const skipped = applyGlossaryImport({
      existingStore: store,
      imported: parsedValid.data,
      duplicateStrategy: 'skip',
    });
    assert.equal(skipped.addedEntries, 1);
    assert.equal(skipped.skippedEntries, 1);
    assert.equal(skipped.updatedEntries, 0);
    assert.equal(skipped.addedProjects, 1);
    assert.equal(
      skipped.nextStore.entries.find((e) => e.sourceTerm === '팀장님')?.targetTerm,
      'Pak Ketua Tim'
    );

    const overwritten = applyGlossaryImport({
      existingStore: store,
      imported: parsedValid.data,
      duplicateStrategy: 'overwrite',
    });
    assert.equal(overwritten.updatedEntries, 1);
    assert.equal(
      overwritten.nextStore.entries.find((e) => e.sourceTerm === '팀장님')?.targetTerm,
      'Ketua Tim Lee'
    );
  }
}

// ---------------------------------------------------------------------------
// 4. Non-Destructive Idempotent Legacy Migration
// ---------------------------------------------------------------------------
{
  const legacyPayload = JSON.stringify({
    comicType: 'manhwa',
    sourceLanguage: 'ko',
    translationNaturalness: 'formal_ringan',
    glossary: [
      { id: 'old_1', sourceTerm: '폐하', targetTerm: 'Yang Mulia' },
      { id: 'old_2', sourceTerm: '공작', targetTerm: 'Duke' },
    ],
  });

  const storage = createMemoryStorage({
    [SETTINGS_STORAGE_KEY]: legacyPayload,
  });

  const firstRun = loadAndMigrateTranslationStore(storage);
  assert.equal(firstRun.migrationError, null);
  assert.equal(firstRun.migratedLegacyCount, 2);
  assert.equal(firstRun.store.entries.length, 2);
  assert.equal(firstRun.store.entries[0]?.scope, 'global');
  assert.equal(firstRun.store.entries[0]?.projectId, GLOBAL_PROJECT_ID);

  // Legacy data & backup preserved intact
  assert.equal(storage.getItem(SETTINGS_STORAGE_KEY), legacyPayload);
  assert.equal(storage.getItem(SETTINGS_BACKUP_STORAGE_KEY), legacyPayload);

  // Migrated project inherits sourceLanguage and mapped translationStyle
  const mainProj = firstRun.store.projects.find((p) => p.id !== GLOBAL_PROJECT_ID);
  assert.equal(mainProj?.translationConfig.sourceLanguage, 'ko');
  assert.equal(mainProj?.translationConfig.translationStyle, 'dewasa_serius');

  // Re-running migration is idempotent (0 duplicates added)
  const secondRun = loadAndMigrateTranslationStore(storage);
  assert.equal(secondRun.migratedLegacyCount, 0);
  assert.equal(secondRun.store.entries.length, 2);

  // Corrupted v2 does NOT wipe legacy v1 settings
  const corruptedStorage = createMemoryStorage({
    [SETTINGS_STORAGE_KEY]: legacyPayload,
    [TRANSLATION_STORE_STORAGE_KEY]: '{broken',
  });
  const corruptRes = loadAndMigrateTranslationStore(corruptedStorage);
  assert.ok(corruptRes.migrationError);
  assert.equal(corruptRes.store.projects.length >= 2, true);
  assert.equal(corruptedStorage.getItem(SETTINGS_STORAGE_KEY), legacyPayload);
}

// ---------------------------------------------------------------------------
// 5. Prompt Builder Includes All Gaya Terjemahan, Konteks Antarchapter, & Glosarium
// ---------------------------------------------------------------------------
{
  const promptHonorificKeep = buildIndonesianTranslationPrompt({
    comicType: 'manhwa',
    sourceLanguage: 'ko',
    sfxEnabled: false,
    styleConfig: createDefaultProjectTranslationConfig({
      translationStyle: 'lembut_romantis',
      pronounStyle: 'aku_kau',
      koreanHonorificMode: 'pertahankan',
      languageNuance: 'hangat_halus',
      additionalInstructions: 'Jaga nada puitis pada monolog batin.',
      chapterContextEnabled: true,
      chapterContextSummary: 'Sera baru saja berdamai dengan Hyunwoo di chapter 14.',
    }),
    glossary: [
      {
        sourceTerm: '세라',
        targetTerm: 'Sera',
        notes: 'Nama tokoh utama wanita',
        scope: 'project_genre',
      },
    ],
    items: [
      { bubbleId: 'b1', readingOrder: 1, category: 'round', panelId: 'p1', ocrText: '오빠, 가지 마.' },
    ],
  });

  assert.ok(promptHonorificKeep.includes('Lembut & Romantis'));
  assert.ok(promptHonorificKeep.includes('Aku–Kau'));
  assert.ok(promptHonorificKeep.includes('PERTAHANKAN seluruh panggilan Korea asli'));
  assert.ok(promptHonorificKeep.includes('Hangat & Halus'));
  assert.ok(promptHonorificKeep.includes('Jaga nada puitis pada monolog batin.'));
  assert.ok(promptHonorificKeep.includes('Sera baru saja berdamai dengan Hyunwoo di chapter 14.'));
  assert.ok(promptHonorificKeep.includes('STANDAR KUALITAS TERJEMAHAN MILUNA'));
  assert.ok(promptHonorificKeep.includes('(Konteks: Nama tokoh utama wanita)'));

  const promptContextOff = buildIndonesianTranslationPrompt({
    comicType: 'manhwa',
    sourceLanguage: 'ko',
    sfxEnabled: true,
    styleConfig: createDefaultProjectTranslationConfig({
      koreanHonorificMode: 'custom',
      koreanHonorificMappings: [{ id: '1', term: 'Oppa', equivalent: 'Kakak' }],
      chapterContextEnabled: false,
      chapterContextSummary: 'RAHASIA YANG TIDAK BOLEH IKUT JIKA OFF',
    }),
    items: [{ bubbleId: 'b1', readingOrder: 1, category: 'round', panelId: 'p1', ocrText: '오빠!' }],
  });

  assert.ok(promptContextOff.includes('"Oppa" -> "Kakak"'));
  assert.equal(promptContextOff.includes('RAHASIA YANG TIDAK BOLEH IKUT JIKA OFF'), false);
}

// ---------------------------------------------------------------------------
// 6. Workspace SFX ON/OFF + Output Legend Bawaan & Custom Formatting
// ---------------------------------------------------------------------------
{
  const blocks: OcrBubbleBlock[] = [
    {
      id: '1',
      panelId: 'p1',
      bubbleId: 'b1',
      category: 'round',
      detectedType: 'round_bubble',
      order: 1,
      readingOrder: 1,
      ocrText: 'Wait!',
      translatedText: 'Tunggu!',
    },
    {
      id: '2',
      panelId: 'p1',
      bubbleId: 'b2',
      category: 'sfx',
      detectedType: 'sfx',
      order: 2,
      readingOrder: 2,
      ocrText: 'BOOM',
      translatedText: 'DUAR',
    },
  ];

  const visibleWhenOff = getVisibleBlocksForSettings(blocks, {
    sfxEnabled: false,
    legendVisibility: { round: true, box: true, sfx: true, outside: true },
  });
  assert.equal(visibleWhenOff.length, 1);

  const customOut = formatBlocksWithLegend(
    blocks,
    { legendSymbols: { round: '((', box: '[[', sfx: '**', outside: '>>' } },
    'translation'
  );
  assert.ok(customOut.includes('(( : Tunggu!'));
  assert.ok(customOut.includes('** : DUAR'));

  const chapterOut = buildChapterExportText({
    mode: 'ocr',
    settings: {
      sfxEnabled: true,
      legendVisibility: { round: true, box: true, sfx: true, outside: true },
      legendSymbols: { round: '()', box: '[]', sfx: '//', outside: '"' },
    },
    queue: [
      {
        id: 'img1',
        fileName: 'p01.png',
        fileSize: 100,
        mimeType: 'image/png',
        lastModified: 1,
        fingerprint: 'f1',
        order: 1,
        thumbnailUrl: '',
        comicType: 'manhwa',
        status: 'done',
        blocks,
      },
    ],
  });
  assert.ok(chapterOut.text.includes('() : Wait!'));
  assert.ok(chapterOut.text.includes('// : BOOM'));
}

console.log('All REVISI FINAL checks (Priority, Isolation, Genres, JSON Export/Import, Migration, Styles, SFX, Legend) passed!');
