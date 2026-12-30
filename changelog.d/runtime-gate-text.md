### Documentation

- **The `enforcement.gates.runtime` description says which `console.error` calls fail.** The
  schema's tooltip said the gate fails an entry for any `console.error`; it fails one for a
  `console.error` other than a React development warning, which is recorded as a warning
  ([spec.md](../docs/spec.md#runtime-signals)), as the code and docs/configuration.md already said.
