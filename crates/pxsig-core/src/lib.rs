#![forbid(unsafe_code)]
//! # pxsig-core
//!
//! Pure pixel-fingerprint engine — no IO, no CLI. Produces **spec v1** records and the
//! metric definitions in `docs/spec.md`, and packs them into `.psig` baselines (`psig`).
//!
//! The public surface is deliberately small:
//! - [`signature::signature_of`] — build a signature from decoded RGBA pixels.
//! - [`record::PxsigRecord`] — serde model for the spec v1 record.
//! - [`psig`] — the `.psig` container: record, raw signature and baseline image.
//! - [`compare::compare`] — diff a current render against a baseline signature.
//!
//! IO (PNG decode, files, diff artifacts) lives in `pxsig-cli`.

pub mod color;
pub mod compare;
pub mod detail;
pub mod hash;
pub mod metrics;
pub mod perf;
pub mod pixeldiff;
pub mod psig;
pub mod record;
pub mod signature;
pub mod text;
pub mod trim;

pub use color::{apply_color, ColorGate, ColorMetrics};
pub use compare::{compare, CompareResult, GateThresholds, Metrics};
pub use detail::{detail_of, Detail, DetailGate, DetailMetrics, DetailParams, DetailRecord};
pub use pixeldiff::{pixel_diff, PixelDiff, Region};
pub use psig::Psig;
pub use record::{PxsigRecord, SpecConfig, SPEC_VERSION};
pub use signature::{downsample, signature_of, to_gray, Signature};
pub use trim::{content_box, crop, TrimBox};
