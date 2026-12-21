// Window coordinates use physical pixels. Preserve the logical size on a
// different monitor, including the frame, and stay inside its work area.
pub(super) fn fit_axis(
    start: i32,
    available: u32,
    outer: u32,
    inner: u32,
    ratio: f64,
) -> (i32, u32) {
    let frame = ((outer.saturating_sub(inner) as f64) * ratio).ceil() as u32;
    let size = ((inner as f64 * ratio).round() as u32)
        .min(available.saturating_sub(frame))
        .max(1);
    let margin = available.saturating_sub(size.saturating_add(frame)) / 2;
    (start.saturating_add(margin as i32), size)
}

#[cfg(test)]
mod tests {
    use super::fit_axis;

    #[test]
    fn recover_after_monitor_removal() {
        // A 2x external display disappeared. Restore an oversized window to a
        // laptop display, leaving the menu bar and the dock entirely clear.
        assert_eq!(fit_axis(0, 1280, 3800, 3800, 0.5), (0, 1280));
        assert_eq!(fit_axis(28, 700, 2024, 1968, 0.5), (28, 672));
        // A detached inspector moves onto a high-DPI display left of the origin.
        assert_eq!(fit_axis(-2880, 2880, 410, 410, 2.0), (-1850, 820));
        assert_eq!(fit_axis(48, 1692, 758, 730, 2.0), (136, 1460));
        // Preserve a smaller inspector unchanged on a display of equal scale.
        assert_eq!(fit_axis(50, 1000, 420, 410, 1.0), (340, 410));
    }
}
