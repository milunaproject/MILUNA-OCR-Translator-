import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearSessionVerification,
  consumeSessionVerifiedStamp,
  deleteSessionApiConfig,
  getOrCreateSessionId,
  getSessionApiConfig,
  markSessionTestVerified,
  readSessionIdOnly,
  saveSessionApiConfig,
  toPublicSummary,
  type CustomApiFormat,
  type ServerApiProvider,
} from './server/apiVault.ts';
import { runSingleImageVisionOcr } from './server/ocrClient.ts';
import {
  normalizeGeminiApiRoot,
  normalizeModelName,
  SUMOPOD_DEFAULT_VISION_MODELS,
  testProviderConnection,
  validateExternalEndpointUrl,
} from './server/providerClient.ts';
import {
  runChapterContextSummary,
  runSinglePageBatchTranslation,
} from './server/translationClient.ts';
import type {
  BubbleCategory,
  ComicType,
  SourceLanguage,
} from './src/types/miluna.ts';
import type {
  GlossaryScope,
  KoreanHonorificMode,
  LanguageNuanceId,
  ProjectTranslationConfig,
  PronounStyleId,
  ResolvedGlossaryTerm,
  TranslationStyleId,
} from './src/types/translation.ts';
import type {
  PreviousPageContextItem,
  TranslationInputItem,
} from './src/utils/translationContract.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function isValidProvider(val: unknown): val is ServerApiProvider {
  return val === 'sumopod' || val === 'custom';
}

function isValidCustomFormat(val: unknown): val is CustomApiFormat {
  return val === 'openai_compatible' || val === 'gemini' || val === 'anthropic';
}

function isValidComicType(val: unknown): val is ComicType {
  return val === 'manhwa' || val === 'manga';
}

function isValidSourceLanguage(val: unknown): val is SourceLanguage {
  return val === 'auto' || val === 'ko' || val === 'en';
}

function verifyMutationOriginAndHeader(req: Request, res: Response, next: NextFunction) {
  const requestedWith = req.headers['x-requested-with'];
  if (!requestedWith) {
    res.status(403).json({ error: 'Permintaan tidak sah (header keamanan tidak ditemukan).' });
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    const forwardedHost = req.headers['x-forwarded-host'];
    const hostHeader =
      typeof forwardedHost === 'string'
        ? forwardedHost.split(',')[0].trim()
        : req.headers.host;

    try {
      const originHost = new URL(origin).host;
      if (hostHeader && originHost !== hostHeader) {
        res.status(403).json({ error: 'Origin permintaan tidak cocok dengan host aplikasi.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Origin permintaan tidak valid.' });
      return;
    }
  }

  next();
}

async function resolveNormalizedEndpoint(
  provider: ServerApiProvider,
  rawEndpoint: string
): Promise<{ ok: boolean; endpoint: string; error?: string }> {
  if (provider === 'sumopod') {
    return { ok: true, endpoint: '' };
  }
  const check = await validateExternalEndpointUrl(rawEndpoint);
  if (!check.valid || !check.normalizedUrl) {
    return { ok: false, endpoint: '', error: check.error };
  }
  return { ok: true, endpoint: check.normalizedUrl };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const smallJsonParser = express.json({ limit: '64kb' });
  const ocrJsonParser = express.json({ limit: '16mb' });

  // Read current session BYOK API configuration (returns masked metadata only, never raw key)
  app.get('/api/provider/config', (req, res) => {
    const sessionId = getOrCreateSessionId(req, res);
    const saved = getSessionApiConfig(sessionId);
    res.json({
      config: toPublicSummary(saved),
      sumopodModels: SUMOPOD_DEFAULT_VISION_MODELS,
    });
  });

  // Test connection without saving first; never logs API keys
  app.post('/api/provider/test', smallJsonParser, verifyMutationOriginAndHeader, async (req, res) => {
    const sessionId = getOrCreateSessionId(req, res);
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (!isValidProvider(body.provider)) {
      res.status(400).json({
        ok: false,
        code: 'UNKNOWN_ERROR',
        message: 'Provider API tidak valid.',
      });
      return;
    }

    const provider = body.provider;
    const model = typeof body.model === 'string' ? body.model.trim() : '';
    const rawEndpoint = typeof body.customEndpoint === 'string' ? body.customEndpoint.trim() : '';
    const customFormat: CustomApiFormat = isValidCustomFormat(body.customFormat)
      ? body.customFormat
      : 'openai_compatible';
    const allowPaidVisionProbe = body.allowPaidVisionProbe === true;

    const existing = getSessionApiConfig(sessionId);
    const submittedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';

    const endpointResolution = await resolveNormalizedEndpoint(provider, rawEndpoint);
    if (!endpointResolution.ok) {
      res.json({
        ok: false,
        code: 'INVALID_ENDPOINT',
        message: endpointResolution.error ?? 'Endpoint API tidak valid.',
      });
      return;
    }

    const canReuseSavedKey =
      !submittedKey &&
      existing !== null &&
      existing.provider === provider &&
      (provider === 'sumopod' || existing.customEndpoint === endpointResolution.endpoint);

    const effectiveKey = submittedKey || (canReuseSavedKey ? existing.apiKey : '');

    const result = await testProviderConnection({
      provider,
      apiKey: effectiveKey,
      model,
      customEndpoint: endpointResolution.endpoint,
      customFormat,
      allowPaidVisionProbe,
    });

    if (result.ok) {
      markSessionTestVerified(sessionId, {
        provider,
        apiKey: effectiveKey,
        model,
        customEndpoint: endpointResolution.endpoint,
        customFormat: result.detectedFormat ?? customFormat,
      });
    } else {
      clearSessionVerification(sessionId);
    }

    res.json(result);
  });

  // Save configuration only after a successful connection test
  app.post('/api/provider/save', smallJsonParser, verifyMutationOriginAndHeader, async (req, res) => {
    const sessionId = getOrCreateSessionId(req, res);
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (!isValidProvider(body.provider)) {
      res.status(400).json({ error: 'Provider API tidak valid.' });
      return;
    }

    const provider = body.provider;
    const model = typeof body.model === 'string' ? body.model.trim() : '';
    const rawEndpoint = typeof body.customEndpoint === 'string' ? body.customEndpoint.trim() : '';
    const customFormat: CustomApiFormat = isValidCustomFormat(body.customFormat)
      ? body.customFormat
      : 'openai_compatible';

    const endpointResolution = await resolveNormalizedEndpoint(provider, rawEndpoint);
    if (!endpointResolution.ok) {
      res.status(400).json({ error: endpointResolution.error ?? 'Endpoint API tidak valid.' });
      return;
    }

    const existing = getSessionApiConfig(sessionId);
    const submittedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const canReuseSavedKey =
      !submittedKey &&
      existing !== null &&
      existing.provider === provider &&
      (provider === 'sumopod' || existing.customEndpoint === endpointResolution.endpoint);

    const effectiveKey = submittedKey || (canReuseSavedKey ? existing.apiKey : '');
    if (!effectiveKey || !model) {
      res.status(400).json({ error: 'API Key dan model wajib diisi.' });
      return;
    }

    const verifiedAt = consumeSessionVerifiedStamp(sessionId, {
      provider,
      apiKey: effectiveKey,
      model,
      customEndpoint: endpointResolution.endpoint,
      customFormat,
    });

    if (!verifiedAt) {
      res.status(400).json({
        error: 'Harap jalankan Tes Koneksi hingga berhasil terlebih dahulu sebelum menyimpan.',
      });
      return;
    }

    const effectiveFormat: CustomApiFormat =
      provider === 'sumopod' ? 'openai_compatible' : customFormat;
    const cleanSavedModel = normalizeModelName(model, effectiveFormat) || model;
    const cleanSavedEndpoint =
      provider === 'custom' && effectiveFormat === 'gemini'
        ? normalizeGeminiApiRoot(endpointResolution.endpoint)
        : endpointResolution.endpoint;

    const saved = saveSessionApiConfig(sessionId, {
      provider,
      apiKey: effectiveKey,
      model: cleanSavedModel,
      customEndpoint: cleanSavedEndpoint,
      customFormat,
      lastTestedAt: verifiedAt,
    });

    res.json({ config: toPublicSummary(saved) });
  });

  // Delete saved session API configuration
  app.delete('/api/provider/config', verifyMutationOriginAndHeader, (req, res) => {
    const sessionId = readSessionIdOnly(req);
    deleteSessionApiConfig(sessionId);
    res.json({ config: toPublicSummary(null) });
  });

  // Single-request AI Vision OCR for one comic page using user's encrypted BYOK session key
  app.post('/api/ocr/process', ocrJsonParser, verifyMutationOriginAndHeader, async (req, res) => {
    const sessionId = readSessionIdOnly(req);
    const savedConfig = getSessionApiConfig(sessionId);

    if (!savedConfig) {
      res.status(401).json({
        ok: false,
        errorMessage: 'API Key belum dikonfigurasi. Silakan atur dan simpan API Key pribadi di menu Pengaturan.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';
    const comicType: ComicType = isValidComicType(body.comicType) ? body.comicType : 'manhwa';
    const sourceLanguage: SourceLanguage = isValidSourceLanguage(body.sourceLanguage)
      ? body.sourceLanguage
      : 'auto';
    const sfxEnabled = body.sfxEnabled !== false;

    const result = await runSingleImageVisionOcr({
      config: savedConfig,
      imageBase64,
      mimeType,
      comicType,
      sourceLanguage,
      sfxEnabled,
    });

    if (!result.ok) {
      res.status(422).json(result);
      return;
    }

    res.json(result);
  });

  // Single-request batch Indonesian translation for one comic page using user's encrypted BYOK key
  const translateJsonParser = express.json({ limit: '256kb' });
  const VALID_CATEGORIES = new Set<BubbleCategory>(['round', 'box', 'sfx', 'outside']);

  app.post('/api/translate/page', translateJsonParser, verifyMutationOriginAndHeader, async (req, res) => {
    const sessionId = readSessionIdOnly(req);
    const savedConfig = getSessionApiConfig(sessionId);

    if (!savedConfig) {
      res.status(401).json({
        ok: false,
        errorMessage: 'API Key belum dikonfigurasi. Silakan atur dan simpan API Key pribadi di menu Pengaturan.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const comicType: ComicType = isValidComicType(body.comicType) ? body.comicType : 'manhwa';
    const sourceLanguage: SourceLanguage = isValidSourceLanguage(body.sourceLanguage)
      ? body.sourceLanguage
      : 'auto';
    const naturalness = body.naturalness === 'formal_ringan' ? 'formal_ringan' : 'natural';
    const sfxEnabled = body.sfxEnabled !== false;
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (rawItems.length === 0) {
      res.json({ ok: true, translations: {} });
      return;
    }

    if (rawItems.length > 200) {
      res.status(400).json({
        ok: false,
        errorMessage: 'Jumlah blok teks dalam satu halaman melebihi batas maksimum (200 blok).',
      });
      return;
    }

    const items: TranslationInputItem[] = rawItems
      .map((entry, idx): TranslationInputItem | null => {
        if (!entry || typeof entry !== 'object') return null;
        const item = entry as Record<string, unknown>;
        const bubbleId =
          typeof item.bubbleId === 'string' && item.bubbleId.trim()
            ? item.bubbleId.trim().slice(0, 80)
            : `b_${idx + 1}`;
        const category: BubbleCategory =
          typeof item.category === 'string' && VALID_CATEGORIES.has(item.category as BubbleCategory)
            ? (item.category as BubbleCategory)
            : 'round';
        const ocrText =
          typeof item.ocrText === 'string' ? item.ocrText.trim().slice(0, 4000) : '';
        if (!ocrText) return null;

        return {
          bubbleId,
          readingOrder:
            typeof item.readingOrder === 'number' && Number.isFinite(item.readingOrder)
              ? item.readingOrder
              : idx + 1,
          category,
          panelId: typeof item.panelId === 'string' ? item.panelId.slice(0, 80) : null,
          ocrText,
        };
      })
      .filter((x): x is TranslationInputItem => x !== null);

    const rawGlossary = Array.isArray(body.glossary) ? body.glossary : [];
    const validScopes = new Set<string>(['project_genre', 'project', 'genre', 'global']);
    const glossary: ResolvedGlossaryTerm[] = rawGlossary
      .slice(0, 150)
      .map((entry): ResolvedGlossaryTerm | null => {
        if (!entry || typeof entry !== 'object') return null;
        const g = entry as Record<string, unknown>;
        const sourceTerm = typeof g.sourceTerm === 'string' ? g.sourceTerm.trim().slice(0, 120) : '';
        const targetTerm = typeof g.targetTerm === 'string' ? g.targetTerm.trim().slice(0, 120) : '';
        if (!sourceTerm || !targetTerm) return null;
        const notes = typeof g.notes === 'string' ? g.notes.trim().slice(0, 240) : '';
        const scope: GlossaryScope =
          typeof g.scope === 'string' && validScopes.has(g.scope)
            ? (g.scope as GlossaryScope)
            : 'global';
        return {
          sourceTerm,
          targetTerm,
          ...(notes ? { notes } : {}),
          scope,
        };
      })
      .filter((x): x is ResolvedGlossaryTerm => x !== null);

    let styleConfig: Partial<ProjectTranslationConfig> | undefined;
    if (body.styleConfig && typeof body.styleConfig === 'object') {
      const sc = body.styleConfig as Record<string, unknown>;
      const validStyles = new Set<string>([
        'natural',
        'lembut_romantis',
        'dewasa_serius',
        'santai_akrab',
        'intim_intens',
        'custom',
      ]);
      const validPronouns = new Set<string>(['aku_kamu', 'aku_kau', 'saya_kamu', 'custom']);
      const validHonorifics = new Set<string>(['pertahankan', 'sesuaikan_konteks', 'custom']);
      const validNuances = new Set<string>([
        'seimbang',
        'hangat_halus',
        'dramatis_tegas',
        'ringan_santai',
        'custom',
      ]);

      const rawMappings = Array.isArray(sc.koreanHonorificMappings)
        ? sc.koreanHonorificMappings
        : [];
      const koreanHonorificMappings = rawMappings
        .slice(0, 40)
        .map((m, idx) => {
          if (!m || typeof m !== 'object') return null;
          const obj = m as Record<string, unknown>;
          const term = typeof obj.term === 'string' ? obj.term.trim().slice(0, 50) : '';
          const equivalent =
            typeof obj.equivalent === 'string' ? obj.equivalent.trim().slice(0, 50) : '';
          if (!term || !equivalent) return null;
          return {
            id: typeof obj.id === 'string' ? obj.id.slice(0, 40) : `kh_${idx}`,
            term,
            equivalent,
          };
        })
        .filter((x): x is { id: string; term: string; equivalent: string } => x !== null);

      const chapterContextEnabled = sc.chapterContextEnabled === true;

      styleConfig = {
        sourceLanguage,
        translationStyle:
          typeof sc.translationStyle === 'string' && validStyles.has(sc.translationStyle)
            ? (sc.translationStyle as TranslationStyleId)
            : 'natural',
        customTranslationStyleDesc:
          typeof sc.customTranslationStyleDesc === 'string'
            ? sc.customTranslationStyleDesc.trim().slice(0, 500)
            : '',
        pronounStyle:
          typeof sc.pronounStyle === 'string' && validPronouns.has(sc.pronounStyle)
            ? (sc.pronounStyle as PronounStyleId)
            : 'aku_kamu',
        customPronouns:
          typeof sc.customPronouns === 'string' ? sc.customPronouns.trim().slice(0, 100) : '',
        koreanHonorificMode:
          typeof sc.koreanHonorificMode === 'string' && validHonorifics.has(sc.koreanHonorificMode)
            ? (sc.koreanHonorificMode as KoreanHonorificMode)
            : 'sesuaikan_konteks',
        koreanHonorificMappings,
        languageNuance:
          typeof sc.languageNuance === 'string' && validNuances.has(sc.languageNuance)
            ? (sc.languageNuance as LanguageNuanceId)
            : 'seimbang',
        customLanguageNuance:
          typeof sc.customLanguageNuance === 'string'
            ? sc.customLanguageNuance.trim().slice(0, 300)
            : '',
        additionalInstructions:
          typeof sc.additionalInstructions === 'string'
            ? sc.additionalInstructions.trim().slice(0, 1200)
            : '',
        chapterContextEnabled,
        chapterContextSummary:
          chapterContextEnabled && typeof sc.chapterContextSummary === 'string'
            ? sc.chapterContextSummary.trim().slice(0, 2000)
            : '',
      };
    }

    const rawPrevContext = Array.isArray(body.previousPageContext)
      ? body.previousPageContext
      : [];
    const previousPageContext: PreviousPageContextItem[] = rawPrevContext
      .slice(-12)
      .map((entry): PreviousPageContextItem | null => {
        if (!entry || typeof entry !== 'object') return null;
        const p = entry as Record<string, unknown>;
        const ocrText = typeof p.ocrText === 'string' ? p.ocrText.trim().slice(0, 600) : '';
        const translatedText =
          typeof p.translatedText === 'string' ? p.translatedText.trim().slice(0, 600) : '';
        if (!ocrText || !translatedText) return null;
        const category: BubbleCategory =
          typeof p.category === 'string' && VALID_CATEGORIES.has(p.category as BubbleCategory)
            ? (p.category as BubbleCategory)
            : 'round';
        return { category, ocrText, translatedText };
      })
      .filter((x): x is PreviousPageContextItem => x !== null);

    const result = await runSinglePageBatchTranslation({
      config: savedConfig,
      comicType,
      sourceLanguage,
      naturalness,
      styleConfig,
      sfxEnabled,
      glossary,
      previousPageContext,
      items,
    });

    if (!result.ok) {
      res.status(422).json(result);
      return;
    }

    res.json(result);
  });

  app.post(
    '/api/translate/summarize-context',
    translateJsonParser,
    verifyMutationOriginAndHeader,
    async (req, res) => {
      const sessionId = readSessionIdOnly(req);
      const savedConfig = getSessionApiConfig(sessionId);

      if (!savedConfig) {
        res.status(401).json({
          ok: false,
          errorMessage:
            'API Key belum dikonfigurasi. Silakan atur dan simpan API Key pribadi di menu Pengaturan.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const projectName =
        typeof body.projectName === 'string' && body.projectName.trim()
          ? body.projectName.trim().slice(0, 80)
          : 'Project Utama';
      const existingSummary =
        typeof body.existingSummary === 'string'
          ? body.existingSummary.trim().slice(0, 2000)
          : '';
      const rawDialogues = Array.isArray(body.dialogues) ? body.dialogues : [];
      const dialogues = rawDialogues
        .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        .map((d) => d.trim().slice(0, 400))
        .slice(0, 180);

      const result = await runChapterContextSummary({
        config: savedConfig,
        projectName,
        existingSummary,
        dialogues,
      });

      if (!result.ok) {
        res.status(422).json(result);
        return;
      }

      res.json(result);
    }
  );

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MILUNA OCR Translator server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
