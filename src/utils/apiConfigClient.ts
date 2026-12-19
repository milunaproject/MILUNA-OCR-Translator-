import type {
  ApiProvider,
  CustomApiFormat,
  ProviderTestResult,
  PublicApiConfigSummary,
  VisionModelOption,
} from '../types/miluna';

const CSRF_HEADER = { 'X-Requested-With': 'MILUNA-Client' };

export async function fetchApiConfig(): Promise<{
  config: PublicApiConfigSummary;
  sumopodModels: VisionModelOption[];
}> {
  const response = await fetch('/api/provider/config', {
    method: 'GET',
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw new Error('Gagal memuat status konfigurasi API dari server.');
  }

  return (await response.json()) as {
    config: PublicApiConfigSummary;
    sumopodModels: VisionModelOption[];
  };
}

export async function testApiConnection(payload: {
  provider: ApiProvider;
  apiKey: string;
  model: string;
  customEndpoint: string;
  customFormat: CustomApiFormat;
  allowPaidVisionProbe?: boolean;
}): Promise<ProviderTestResult> {
  const response = await fetch('/api/provider/test', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADER,
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as ProviderTestResult | null;
  if (!response.ok || !data) {
    return {
      ok: false,
      code: 'UNKNOWN_ERROR',
      message: 'Gagal menghubungi server untuk menguji koneksi API.',
    };
  }
  return data;
}

export async function saveApiConfig(payload: {
  provider: ApiProvider;
  apiKey: string;
  model: string;
  customEndpoint: string;
  customFormat: CustomApiFormat;
}): Promise<PublicApiConfigSummary> {
  const response = await fetch('/api/provider/save', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADER,
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as {
    config?: PublicApiConfigSummary;
    error?: string;
  } | null;

  if (!response.ok || !data?.config) {
    throw new Error(data?.error ?? 'Gagal menyimpan konfigurasi API.');
  }

  return data.config;
}

export async function deleteApiConfig(): Promise<PublicApiConfigSummary> {
  const response = await fetch('/api/provider/config', {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {
      ...CSRF_HEADER,
    },
  });

  const data = (await response.json().catch(() => null)) as {
    config?: PublicApiConfigSummary;
    error?: string;
  } | null;

  if (!response.ok || !data?.config) {
    throw new Error(data?.error ?? 'Gagal menghapus konfigurasi API.');
  }

  return data.config;
}
