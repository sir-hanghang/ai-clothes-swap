// Only accept inline raster images. Never dereference a visitor-supplied URL.
export function validPhoto(value) {
  if (typeof value !== 'string' || value.length > 4194330) return false;
  const prefix = /^data:image\/(jpeg|png);base64,/.exec(value);
  if (!prefix) return false;
  const payload = value.slice(prefix[0].length);
  if (payload.length % 4 || /[^A-Za-z0-9+/=]/.test(payload)) return false;
  let raw;
  try { raw = atob(payload); } catch { return false; }
  if (raw.length < 64 || raw.length > 3 * 1024 * 1024) return false;
  if (prefix[1] === 'png') return raw.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR') && raw.endsWith('IEND\xaeB`\x82');
  return raw.startsWith('\xff\xd8\xff') && raw.includes('\xff\xda') && raw.endsWith('\xff\xd9');
}

export async function readCloudBody(request) {
  const max = 8400000;
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '') || Number(request.headers.get('content-length')) > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0, text = '';
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); return null; }
    text += decoder.decode(value, {stream:true});
  }
  try { return JSON.parse(text + decoder.decode()); } catch { return null; }
}
