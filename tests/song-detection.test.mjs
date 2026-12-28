import assert from "node:assert/strict";
import test from "node:test";
import {
  detectSongId,
  extractSpotifyTrackId,
  extractYouTubeVideoId,
  SongChangeTracker,
} from "../.test-dist/song-detection.js";

function link(href) {
  return {
    getAttribute(name) {
      return name === "href" ? href : null;
    },
  };
}

function fakeDocument({ widget = null, contextLink = null } = {}) {
  const widgetElement = widget
    ? {
        querySelector(selector) {
          if (selector.includes("context-item-link")) {
            return widget.contextLink ? link(widget.contextLink) : null;
          }
          if (selector.includes("/track/")) {
            return widget.trackLink ? link(widget.trackLink) : null;
          }
          return null;
        },
      }
    : null;

  return {
    querySelector(selector) {
      if (selector === '[data-testid="now-playing-widget"]') {
        return widgetElement;
      }
      if (selector.includes("context-item-link")) {
        return contextLink ? link(contextLink) : null;
      }
      return null;
    },
  };
}

test("extracts YouTube song ids from watch, shorts, live, embed, and short links", () => {
  assert.equal(extractYouTubeVideoId(new URL("https://www.youtube.com/watch?v=abc123&t=30")), "abc123");
  assert.equal(extractYouTubeVideoId(new URL("https://www.youtube.com/shorts/shortId1")), "shortId1");
  assert.equal(extractYouTubeVideoId(new URL("https://www.youtube.com/live/liveId1?feature=share")), "liveId1");
  assert.equal(extractYouTubeVideoId(new URL("https://www.youtube.com/embed/embedId1")), "embedId1");
  assert.equal(extractYouTubeVideoId(new URL("https://www.youtube.com/feed/subscriptions")), null);
  assert.equal(detectSongId(fakeDocument(), "https://www.youtube.com/watch?v=abc123"), "youtube:abc123");
  assert.equal(detectSongId(fakeDocument(), "https://youtu.be/abc123"), "youtube:abc123");
  assert.equal(detectSongId(fakeDocument(), "https://www.youtube.com/"), null);
});

test("detects Spotify tracks from the now-playing widget, context link, and route", () => {
  assert.equal(extractSpotifyTrackId("/track/routeTrack?si=1"), "routeTrack");
  assert.equal(
    detectSongId(fakeDocument(), "https://open.spotify.com/track/routeTrack?si=1"),
    "spotify:routeTrack",
  );
  assert.equal(
    detectSongId(
      fakeDocument({ widget: { contextLink: "/track/widgetTrack" } }),
      "https://open.spotify.com/playlist/playlistId",
    ),
    "spotify:widgetTrack",
  );
  assert.equal(
    detectSongId(
      fakeDocument({ widget: { trackLink: "https://open.spotify.com/track/fallbackTrack" } }),
      "https://open.spotify.com/album/albumId",
    ),
    "spotify:fallbackTrack",
  );
  assert.equal(
    detectSongId(
      fakeDocument({ contextLink: "/track/directTrack" }),
      "https://open.spotify.com/collection/tracks",
    ),
    "spotify:directTrack",
  );
  assert.equal(detectSongId(fakeDocument(), "https://open.spotify.com/"), null);
  assert.equal(detectSongId(fakeDocument(), "https://example.com/track/notSpotify"), null);
});

test("tracks song changes without resetting on first detection or empty pages", () => {
  const tracker = new SongChangeTracker(null);
  assert.equal(tracker.update(null), null);
  assert.equal(tracker.update("youtube:first"), null);
  assert.equal(tracker.update("youtube:first"), null);
  assert.equal(tracker.update(null), null);
  assert.equal(tracker.current, "youtube:first");
  assert.equal(tracker.update("youtube:first"), null);
  assert.equal(tracker.update("spotify:second"), "spotify:second");
  assert.equal(tracker.current, "spotify:second");
  assert.equal(tracker.update("spotify:second"), null);
  assert.equal(tracker.update("spotify:third"), "spotify:third");
});

test("initializes with an existing song id and ignores the first poll", () => {
  const tracker = new SongChangeTracker("youtube:alreadyPlaying");
  assert.equal(tracker.update("youtube:alreadyPlaying"), null);
  assert.equal(tracker.update("youtube:nextSong"), "youtube:nextSong");
});
