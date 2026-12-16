import 'server-only';
import type { VisionFallback } from './types';

/**
 * The local vision-cpu service (Florence-2 + NudeNet on CPU, see vision-cpu/): describes photos
 * the main model declined to. Short English captions; nothing leaves the server.
 */
export function visionCpu(baseUrl: string): VisionFallback {
  const url = `${baseUrl.replace(/\/$/, '')}/caption`;
  return async (image, context) => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), 'image.jpg');
    if (context) form.append('userContext', context.slice(0, 500));
    const res = await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`vision-cpu ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    const body = (await res.json()) as { description?: unknown };
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!description) throw new Error('vision-cpu returned no description');
    console.log('[ai] vision-fallback vision-cpu');
    return description;
  };
}
