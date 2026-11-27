const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

/** Same limits as the server (profiles/images.py), checked before uploading. */
export function checkImageFile(file: File): string | null {
  if (!ACCEPTED.includes(file.type)) return `${file.name}: use a JPG, PNG or WebP image.`;
  if (file.size > MAX_BYTES) return `${file.name}: images must be 10 MB or smaller.`;
  return null;
}

const VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.mov', '.webm'];
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm';

/** Same limits as the server (profiles/videos.py), checked before uploading. */
export function checkVideoFile(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!VIDEO_EXTENSIONS.some((ext) => name.endsWith(ext))) return `${file.name}: use an MP4, MOV or WebM video.`;
  if (file.size > MAX_VIDEO_BYTES) return `${file.name}: videos must be 200 MB or smaller.`;
  return null;
}

/** Portfolio clips (server: profiles/videos.py MAX_PORTFOLIO_SECONDS). */
export const MAX_PORTFOLIO_SECONDS = 30;

/**
 * Length of a video file in seconds, read by the browser; null when it can't
 * tell (the server checks again either way).
 */
export function videoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null);
    el.onerror = () => done(null);
    el.src = url;
  });
}

/** checkVideoFile plus, for portfolio clips, the 30-second limit. */
export async function checkPortfolioVideo(file: File): Promise<string | null> {
  const problem = checkVideoFile(file);
  if (problem) return problem;
  const seconds = await videoDuration(file);
  if (seconds !== null && seconds > MAX_PORTFOLIO_SECONDS + 0.5) {
    return `${file.name}: portfolio videos can be up to ${MAX_PORTFOLIO_SECONDS} seconds long (this one is ${Math.round(seconds)} s).`;
  }
  return null;
}
