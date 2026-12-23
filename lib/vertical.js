// Vertical (portrait) video detection from the YouTube Data API itself, no extra requests.
// videos.list with maxWidth/maxHeight returns player.embedWidth/embedHeight scaled to the video's real
// aspect ratio (they are omitted when the ratio is unknown). Portrait means height > width.
// Use PLAYER_PARTS in the `part` list and EMBED_SIZE in the params of every videos.list call.

export const EMBED_SIZE = { maxWidth: '640' };

export function isVertical(v) {
  const w = Number(v?.player?.embedWidth), h = Number(v?.player?.embedHeight);
  return w > 0 && h > 0 && h > w; // unknown ratio -> not vertical (never hide on missing data)
}
