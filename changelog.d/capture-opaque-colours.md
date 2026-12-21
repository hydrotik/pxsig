### Fixed

- **A box painted only in a colour that computes to `rgb(r, g, 0)` is now a painted element.** The
  text record read any computed colour ending in `, 0)` as transparent, so a box whose only paint was
  a background or border in `#ffd400` (`rgb(255, 212, 0)`), `#ff0000` or another such colour was left
  out of its painted elements. Only an alpha of 0 is transparent now. Also, a box painted only in a
  colour written in `color()`, `oklch()`, `lab()` or `color-mix()` whose computed value ends in
  `/ 0)`, which was recorded as painted, is now left out. The text check uses such a box, to account
  for the changed pixels of a box that copy moved or resized, only when both the baseline's record
  and the render's have it: a box this fix records counts once its baseline is approved again from a
  render captured with this version, and an alpha-0 box left out stops counting at once.
