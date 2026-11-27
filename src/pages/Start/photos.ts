/**
 * Photos for the start page carousels.
 *
 * Every image dropped into `src/assets/photos/` is picked up automatically and
 * dealt out across the rows. To pin images to one carousel instead, put them in
 * `src/assets/photos/row-1/` or `row-2/`; a row with its own folder
 * shows only those. A row with no images shows tinted placeholder frames.
 *
 * Who is in each photo comes from `src/assets/photos/credits.json`, keyed by
 * file name:
 *
 *   { "anna-k.jpg": { "model": "Anna K.", "agency": "Example Models" } }
 *
 * A photo without an entry simply shows no overlay; nothing is made up.
 */
export interface Photo {
  src: string;
  model?: string;
  agency?: string;
}

interface Credit {
  model?: string;
  agency?: string;
}

const images = import.meta.glob<string>('/src/assets/photos/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
  import: 'default',
});

// Optional file, so it's globbed rather than imported.
const creditFiles = import.meta.glob<Record<string, Credit>>('/src/assets/photos/credits.json', {
  eager: true,
  import: 'default',
});
const credits: Record<string, Credit> = Object.values(creditFiles)[0] ?? {};

const rowImages = import.meta.glob<string>('/src/assets/photos/row-*/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
  import: 'default',
});

function toPhotos(sources: Record<string, string>): Photo[] {
  return Object.keys(sources)
    .sort()
    .map((path) => {
      const fileName = path.split('/').pop() ?? '';
      const credit = credits[fileName] ?? {};
      return { src: sources[path], model: credit.model?.trim(), agency: credit.agency?.trim() };
    });
}

export const PHOTOS: Photo[] = toPhotos(images);

/** Photos pinned to a row via `row-N/`, keyed by row number (1-based). */
const PINNED: Record<number, Photo[]> = {};
for (const [path, src] of Object.entries(rowImages)) {
  const row = Number(path.match(/\/row-(\d+)\//)?.[1]);
  (PINNED[row] ??= []).push(...toPhotos({ [path]: src }));
}
for (const photos of Object.values(PINNED)) photos.sort((a, b) => a.src.localeCompare(b.src));

/** Each row's photos: its own `row-N/` folder if it has one, otherwise its share of the rest. */
export function photosForRows(rows: number): Photo[][] {
  const unpinned = Array.from({ length: rows }, (_, i) => i + 1).filter((row) => !PINNED[row]);
  const shared = splitIntoRows(PHOTOS, unpinned.length);
  return Array.from({ length: rows }, (_, i) => PINNED[i + 1] ?? shared[unpinned.indexOf(i + 1)]);
}

/** Number of placeholder frames shown per carousel while there are no photos. */
export const PLACEHOLDER_COUNT = 8;

/**
 * Deals the photos out across `rows` carousels in turn, so each photo appears in
 * exactly one row. With fewer photos than rows, every row gets all of them so
 * no carousel is left empty.
 */
function splitIntoRows(photos: Photo[], rows: number): Photo[][] {
  if (photos.length < rows) return Array.from({ length: rows }, () => photos);
  return Array.from({ length: rows }, (_, row) => photos.filter((_, i) => i % rows === row));
}
