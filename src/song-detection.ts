interface SongDocument {
  querySelector(selector: string): Element | null;
}

const SPOTIFY_WIDGET_SELECTORS = [
  '[data-testid="now-playing-widget"]',
  '[data-testid="now-playing-bar"]',
  "footer",
];

export function detectSongId(document: SongDocument, href: string): string | null {
  const url = parseUrl(href);
  if (!url) {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    const videoId = extractYouTubeVideoId(url);
    return videoId ? `youtube:${videoId}` : null;
  }

  if (host === "youtu.be") {
    const videoId = url.pathname.split("/").filter(Boolean)[0];
    return videoId ? `youtube:${videoId}` : null;
  }

  if (host === "open.spotify.com" || host.endsWith(".spotify.com")) {
    const trackId = findSpotifyTrackId(document, url);
    return trackId ? `spotify:${trackId}` : null;
  }

  return null;
}

export function extractYouTubeVideoId(url: URL): string | null {
  if (url.pathname === "/watch" || url.pathname === "/watch/") {
    return normalizeId(url.searchParams.get("v"));
  }

  const pathMatch = url.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
  return normalizeId(pathMatch?.[1] ?? null);
}

export function extractSpotifyTrackId(value: string): string | null {
  const url = parseUrl(value, "https://open.spotify.com");
  const pathname = url ? url.pathname : value;
  const match = pathname.match(/(?:^|\/)track\/([^/?#]+)/);
  return normalizeId(match?.[1] ?? null);
}

export class SongChangeTracker {
  private currentSongId: string | null;

  constructor(initialSongId: string | null = null) {
    this.currentSongId = initialSongId;
  }

  get current(): string | null {
    return this.currentSongId;
  }

  update(nextSongId: string | null): string | null {
    if (!nextSongId) {
      return null;
    }

    const previousSongId = this.currentSongId;
    this.currentSongId = nextSongId;
    return previousSongId !== null && previousSongId !== nextSongId ? nextSongId : null;
  }
}

function findSpotifyTrackId(document: SongDocument, url: URL): string | null {
  for (const selector of SPOTIFY_WIDGET_SELECTORS) {
    const container = document.querySelector(selector);
    if (!container) {
      continue;
    }

    const link =
      container.querySelector('a[data-testid="context-item-link"]') ??
      container.querySelector('a[href*="/track/"]');
    const trackId = extractSpotifyTrackId(readHref(link));
    if (trackId) {
      return trackId;
    }
  }

  const directLink = document.querySelector('a[data-testid="context-item-link"]');
  const directTrackId = extractSpotifyTrackId(readHref(directLink));
  if (directTrackId) {
    return directTrackId;
  }

  return extractSpotifyTrackId(url.pathname);
}

function readHref(element: Element | null): string {
  if (!element) {
    return "";
  }
  return element.getAttribute("href") ?? (element as HTMLAnchorElement).href ?? "";
}

function parseUrl(value: string, base?: string): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

function normalizeId(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
