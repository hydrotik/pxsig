//! The 8-connected components of a grid's cells, for the flat-area check and the diff's regions.

/// Each 8-connected component of the cells of a `w`×`h` grid (row by row) where `on` holds,
/// in the order of its first cell. `each` gets a component's cells in the order the fill reaches
/// them (a stack; neighbours row by row).
pub(crate) fn components(
    w: usize,
    h: usize,
    on: impl Fn(usize) -> bool,
    mut each: impl FnMut(&[usize]),
) {
    let mut seen = vec![false; w * h];
    let (mut stack, mut cells) = (Vec::new(), Vec::new());
    for start in 0..w * h {
        if seen[start] || !on(start) {
            continue;
        }
        seen[start] = true;
        stack.push(start);
        cells.clear();
        while let Some(i) = stack.pop() {
            cells.push(i);
            let (x, y) = (i % w, i / w);
            for yy in y.saturating_sub(1)..(y + 2).min(h) {
                for xx in x.saturating_sub(1)..(x + 2).min(w) {
                    let j = yy * w + xx;
                    if !seen[j] && on(j) {
                        seen[j] = true;
                        stack.push(j);
                    }
                }
            }
        }
        each(&cells);
    }
}
