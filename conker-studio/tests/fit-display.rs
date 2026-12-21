// Headless windows have no system chrome and both virtual screens are 1x.
#[path = "../src-tauri/src/windows/geometry.rs"]
mod geometry;

fn main() {
    let [left, top, width, height, panel_w, panel_h]: [i32; 6] = std::env::args()
        .skip(1)
        .map(|n| n.parse().unwrap())
        .collect::<Vec<_>>()
        .try_into()
        .unwrap();
    for (start, available, panel) in [(left, width, panel_w), (top, height, panel_h)] {
        let (origin, size) =
            geometry::fit_axis(start, available as u32, panel as u32, panel as u32, 1.);
        println!("{origin} {size}");
    }
}
