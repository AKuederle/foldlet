import { drawThumbnailBlob, onDiscard, photo, thumbnail } from "./projects.js";

const MAX_THUMB_ENTRIES = 128;
const MAX_FULL_ENTRIES = 6;
const MAX_DECODE_CONCURRENCY = 4;

let activeDecodes = 0;
const decodeQueue = [];

function withDecodeSlot(task) {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeDecodes++;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          activeDecodes--;
          const next = decodeQueue.shift();
          if (next) next();
        });
    };
    if (activeDecodes < MAX_DECODE_CONCURRENCY) run();
    else decodeQueue.push(run);
  });
}

async function createThumbnailFromBlob(blob) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        return (await drawThumbnailBlob(bitmap, blob.type)) ?? blob;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to HTMLImageElement for formats unsupported by createImageBitmap.
    }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return (await drawThumbnailBlob(img, blob.type)) ?? blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Bounded ref-counted LRU cache for object URLs with concurrent request deduplication.
export function createUrlCache(maxEntries) {
  const entries = new Map();
  const inflight = new Map();
  let trimScheduled = false;

  function touch(key, entry) {
    entries.delete(key);
    entries.set(key, entry);
  }

  function trim() {
    if (entries.size <= maxEntries) return;
    for (const [key, entry] of entries) {
      if (entries.size <= maxEntries) break;
      if (entry.refs > 0) continue;
      entries.delete(key);
      entry.dead = true;
      if (entry.url) {
        URL.revokeObjectURL(entry.url);
        entry.url = null;
      }
    }
  }

  function peek(key) {
    const entry = entries.get(key);
    if (!entry || entry.dead) return null;
    touch(key, entry);
    return entry;
  }

  function acquire(entry) {
    if (!entry) return null;
    entry.refs++;
    return entry;
  }

  function release(entry) {
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.dead && entry.refs === 0 && entry.url) {
      URL.revokeObjectURL(entry.url);
      entry.url = null;
    } else if (!entry.dead) {
      trim();
    }
  }

  function getOrLoad(key, loader) {
    const cached = peek(key);
    if (cached) return Promise.resolve(cached);
    const pending = inflight.get(key);
    if (pending) return pending;

    const promise = Promise.resolve()
      .then(() => loader(() => inflight.get(key) === promise))
      .then((blob) => {
        if (inflight.get(key) !== promise) return null;
        inflight.delete(key);
        if (!blob) return null;
        const entry = { key, url: URL.createObjectURL(blob), refs: 0, dead: false };
        entries.set(key, entry);
        // Let all consumers acquire their entries before considering eviction.
        if (entries.size > maxEntries && !trimScheduled) {
          trimScheduled = true;
          setTimeout(() => {
            trimScheduled = false;
            trim();
          }, 0);
        }
        return entry;
      })
      .catch((error) => {
        if (inflight.get(key) === promise) inflight.delete(key);
        throw error;
      });
    inflight.set(key, promise);
    return promise;
  }

  function evict(key) {
    inflight.delete(key);
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    entry.dead = true;
    if (entry.refs <= 0 && entry.url) {
      URL.revokeObjectURL(entry.url);
      entry.url = null;
    }
  }

  return { peek, acquire, release, getOrLoad, evict };
}

const thumbCache = createUrlCache(MAX_THUMB_ENTRIES);
const fullCache = createUrlCache(MAX_FULL_ENTRIES);

export function previewKey(item) {
  if (!item) return null;
  if (item.file) return item.file;
  if (item.id) return `id:${item.id}`;
  return null;
}

export function peekThumbnail(item) {
  const key = previewKey(item);
  return key ? thumbCache.peek(key) : null;
}

export function peekFullPhoto(item) {
  const key = previewKey(item);
  const entry = key && fullCache.peek(key);
  return entry?.decoded ? entry : null;
}

export function acquireThumbnail(entry) {
  return thumbCache.acquire(entry);
}

export function releaseThumbnail(entry) {
  thumbCache.release(entry);
}

export function acquireFullPhoto(entry) {
  return fullCache.acquire(entry);
}

export function releaseFullPhoto(entry) {
  fullCache.release(entry);
}

export function loadThumbnail(item) {
  const key = previewKey(item);
  if (!key) return Promise.resolve(null);
  return thumbCache.getOrLoad(key, async (current) => {
    if (item.file)
      return withDecodeSlot(() => (current() ? createThumbnailFromBlob(item.file) : null));
    const stored = await thumbnail(item.id);
    if (stored) return stored;
    const original = await photo(item.id);
    if (!original) return null;
    return withDecodeSlot(() => (current() ? createThumbnailFromBlob(original) : null));
  });
}

export function loadFullPhoto(item) {
  const key = previewKey(item);
  if (!key) return Promise.resolve(null);
  return fullCache.getOrLoad(key, async () => {
    if (item.file) return item.file;
    return (await photo(item.id)) ?? null;
  });
}

export function evictFullPhoto(item) {
  fullCache.evict(previewKey(item));
}

export function evictPhoto(id) {
  if (!id) return;
  const key = `id:${id}`;
  thumbCache.evict(key);
  fullCache.evict(key);
}

export function evictFiles(files) {
  for (const file of files) {
    if (!file) continue;
    thumbCache.evict(file);
    fullCache.evict(file);
  }
}

onDiscard(evictPhoto);
