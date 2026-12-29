//! Fixtures the unit tests share: an empty scratch folder and a small render.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

static N: AtomicUsize = AtomicUsize::new(0);

/// A new empty folder under the temp folder, its name unique to this call, with `subdirs` in it.
pub fn scratch(name: &str, subdirs: &[&str]) -> PathBuf {
    let d = std::env::temp_dir().join(format!(
        "pxsig-test-{}-{}-{name}",
        std::process::id(),
        N.fetch_add(1, Ordering::SeqCst)
    ));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    for sub in subdirs {
        fs::create_dir_all(d.join(sub)).unwrap();
    }
    d
}

/// A 32×32 render; `shade` far apart gives a failing compare.
pub fn png(path: &Path, shade: u8) {
    let px: Vec<u8> = (0..32 * 32)
        .flat_map(|i| [shade, (i % 251) as u8, 40, 255])
        .collect();
    crate::io::encode_png(path, 32, 32, &px).unwrap();
}
