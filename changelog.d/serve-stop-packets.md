### Behaviour changes

- **Stopping `pxsig serve` finishes a rejection's packet first.** A packet is written after the
  reject's answer; Ctrl+C (or SIGTERM) could exit before it was written, leaving it unwritten until
  the entry's next check. The server now waits for packets still being written, for 3 seconds at
  most, before it releases the store lock and exits; a second Ctrl+C exits at once.
  To update: nothing to do; a stop right after a reject can take up to 3 seconds longer.
