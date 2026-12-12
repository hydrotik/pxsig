### Security

- **The engine builds with serde_json 1.0.157.** serde_json 1.0.154 carries two advisories:
  [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649) (deserializing a
  `RawValue` from a `Map` skips JSON validation) and
  [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650) (parsing a `Value` from
  input that uses the `RawValue` marker key can overflow the stack); 1.0.157 fixes both. Neither
  reached pxsig's engine: both code paths exist only when serde_json's `raw_value` feature is on
  (the engine enables serde_json's default features and preserve_order, never raw_value), so the
  engine reads that marker key as an ordinary object key. The update clears `cargo deny check`.
  The JSON pxsig writes is unchanged.
