/**
 * Centralized theme configuration for MILUNA OCR Translator.
 * Updating color tokens here or in src/index.css adjusts the entire app palette.
 */

export const MILUNA_THEME = {
  brandName: 'MILUNA OCR Translator',
  colors: {
    background: 'var(--miluna-bg)',
    canvas: 'var(--miluna-canvas)',
    surface: 'var(--miluna-surface)',
    surfaceAlt: 'var(--miluna-surface-alt)',
    primary: {
      tint: 'var(--miluna-pink-50)',
      soft: 'var(--miluna-pink-100)',
      border: 'var(--miluna-pink-200)',
      accent: 'var(--miluna-pink-500)',
      accentHover: 'var(--miluna-pink-600)',
      text: 'var(--miluna-pink-text)',
    },
    babyBlue: {
      tint: 'var(--miluna-blue-50)',
      soft: 'var(--miluna-blue-100)',
      border: 'var(--miluna-blue-200)',
      accent: 'var(--miluna-blue-500)',
      text: 'var(--miluna-blue-text)',
    },
    lavender: {
      tint: 'var(--miluna-lavender-50)',
      soft: 'var(--miluna-lavender-100)',
      border: 'var(--miluna-lavender-200)',
      accent: 'var(--miluna-lavender-500)',
      text: 'var(--miluna-lavender-text)',
    },
    neutral: {
      ink: 'var(--miluna-ink)',
      muted: 'var(--miluna-ink-muted)',
      subtle: 'var(--miluna-ink-subtle)',
      border: 'var(--miluna-border)',
      borderStrong: 'var(--miluna-border-strong)',
    },
  },
} as const;
