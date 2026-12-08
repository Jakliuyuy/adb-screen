/// Pure cross-platform geometry calculation for pinning a transparent telemetry overlay
/// onto a native Windows `scrcpy.exe` titlebar right beside the window title text.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WindowFrameInput {
    pub frame_left: i32,
    pub frame_top: i32,
    pub frame_right: i32,
    pub frame_bottom: i32,
    pub client_top: i32,
    pub dpi: u32,
    pub is_visible: bool,
    pub is_minimized: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OverlayPlacement {
    pub visible: bool,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl OverlayPlacement {
    pub const HIDDEN: Self = Self {
        visible: false,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
    };
}

/// Estimate rendered logical width (in 96-DPI px) of a Windows titlebar caption string.
/// CJK / wide / emoji characters count ~14px; standard ASCII characters count ~8px.
pub fn estimate_title_width_logical(title: &str) -> f64 {
    let mut width = 0.0;
    for ch in title.chars() {
        if is_wide_title_char(ch) {
            width += 14.0;
        } else if matches!(ch, 'M' | 'W' | '@' | '%') {
            width += 9.5;
        } else if matches!(ch, 'i' | 'l' | 'I' | '1' | '.' | ':' | ' ') {
            width += 5.5;
        } else {
            width += 8.0;
        }
    }
    width
}

fn is_wide_title_char(ch: char) -> bool {
    let cp = ch as u32;
    (0x1100..=0x115F).contains(&cp)
        || (0x2E80..=0xA4CF).contains(&cp)
        || (0xAC00..=0xD7A3).contains(&cp)
        || (0xF900..=0xFAFF).contains(&cp)
        || (0xFE10..=0xFE6F).contains(&cp)
        || (0xFF00..=0xFF60).contains(&cp)
        || (0xFFE0..=0xFFE6).contains(&cp)
        || (0x1F300..=0x1FAFF).contains(&cp)
        || (0x20000..=0x2FFFD).contains(&cp)
}

/// Compute physical-pixel position & dimensions for the floating telemetry overlay
/// inside a native Win32 titlebar, reserving space for the window icon + title on the left
/// and Windows caption buttons (`— □ ×`) on the right.
pub fn compute_titlebar_overlay_placement(
    input: WindowFrameInput,
    title_text: &str,
) -> OverlayPlacement {
    if !input.is_visible || input.is_minimized {
        return OverlayPlacement::HIDDEN;
    }

    let frame_w = input.frame_right - input.frame_left;
    let frame_h = input.frame_bottom - input.frame_top;
    if frame_w <= 0 || frame_h <= 0 {
        return OverlayPlacement::HIDDEN;
    }

    let titlebar_h = input.client_top - input.frame_top;
    if titlebar_h < 20 {
        // Borderless or fullscreen window has no standard titlebar
        return OverlayPlacement::HIDDEN;
    }

    let dpi = if input.dpi == 0 { 96 } else { input.dpi };
    let scale = f64::from(dpi) / 96.0;

    let raw_left = ((38.0 + estimate_title_width_logical(title_text) + 14.0) * scale).round();
    let min_left = (88.0 * scale).round();
    let max_left = (f64::from(frame_w) * 0.45).max(min_left);
    let left_reserve = raw_left.clamp(min_left, max_left) as i32;

    let right_reserve = (146.0 * scale).round() as i32;
    let avail_w = (input.frame_right - right_reserve) - (input.frame_left + left_reserve);
    let min_avail = (76.0 * scale).round() as i32;

    if avail_w < min_avail {
        return OverlayPlacement::HIDDEN;
    }

    let max_w = (310.0 * scale).round() as i32;
    let width = avail_w.min(max_w);
    let inset_y = (2.0 * scale).round() as i32;
    let height = (titlebar_h - inset_y * 2).max(18);
    let x = input.frame_left + left_reserve;
    let y = input.frame_top + inset_y;

    OverlayPlacement {
        visible: true,
        x,
        y,
        width,
        height,
    }
}

/// Sanitize a session ID into a valid Tauri secondary window label (`overlay-<id>`).
pub fn overlay_window_label(session_id: &str) -> String {
    let mut out = String::from("overlay-");
    for ch in session_id.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else {
            out.push('-');
        }
    }
    if out == "overlay-" {
        out.push_str("session");
    }
    out
}

/// Percent-encode a UTF-8 query parameter value cleanly without external dependencies.
pub fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            const HEX: &[u8; 16] = b"0123456789ABCDEF";
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0F) as usize] as char);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portrait_380px_100dpi_ascii_title_fits_cleanly_without_button_collision() {
        let input = WindowFrameInput {
            frame_left: 100,
            frame_top: 50,
            frame_right: 480, // width = 380px
            frame_bottom: 860,
            client_top: 81, // titlebar_h = 31px
            dpi: 96,
            is_visible: true,
            is_minimized: false,
        };
        let p = compute_titlebar_overlay_placement(input, "PLR110");
        assert!(p.visible);
        // Must sit cleanly right of icon+title (>= 88px) and left of caption buttons (146px)
        assert!(p.x >= input.frame_left + 88);
        assert!(p.x + p.width <= input.frame_right - 146);
        assert_eq!(p.y, 52);
        assert_eq!(p.height, 27);
        assert!(p.width >= 76);
    }

    #[test]
    fn portrait_150dpi_scales_reserves_and_height_proportionally() {
        // 380 logical px * 1.5 = 570 physical px; 31 logical titlebar * 1.5 = 47 physical px
        let input = WindowFrameInput {
            frame_left: 200,
            frame_top: 100,
            frame_right: 770,
            frame_bottom: 1300,
            client_top: 147,
            dpi: 144, // 150%
            is_visible: true,
            is_minimized: false,
        };
        let p = compute_titlebar_overlay_placement(input, "PLR110");
        assert!(p.visible);
        // Right reserve = 146 * 1.5 = 219
        assert!(p.x + p.width <= input.frame_right - 219);
        // Left reserve >= 88 * 1.5 = 132
        assert!(p.x >= input.frame_left + 132);
        // Height = 47 - 2*3 = 41
        assert_eq!(p.height, 41);
    }

    #[test]
    fn landscape_1200px_caps_overlay_width_at_310_logical_px() {
        let input = WindowFrameInput {
            frame_left: 0,
            frame_top: 0,
            frame_right: 1200,
            frame_bottom: 700,
            client_top: 32,
            dpi: 96,
            is_visible: true,
            is_minimized: false,
        };
        let p = compute_titlebar_overlay_placement(input, "PLR110");
        assert!(p.visible);
        assert_eq!(p.width, 310);
        assert!(p.x + p.width <= 1200 - 146);
    }

    #[test]
    fn borderless_fullscreen_minimized_and_ultra_narrow_windows_hide_overlay() {
        // Borderless (titlebar_h = 0)
        let borderless = WindowFrameInput {
            frame_left: 0,
            frame_top: 0,
            frame_right: 1080,
            frame_bottom: 1920,
            client_top: 0,
            dpi: 96,
            is_visible: true,
            is_minimized: false,
        };
        assert!(!compute_titlebar_overlay_placement(borderless, "PLR110").visible);

        // Minimized
        let minimized = WindowFrameInput {
            frame_left: -32000,
            frame_top: -32000,
            frame_right: -31500,
            frame_bottom: -31200,
            client_top: -31968,
            dpi: 96,
            is_visible: true,
            is_minimized: true,
        };
        assert!(!compute_titlebar_overlay_placement(minimized, "PLR110").visible);

        // Ultra-narrow window (260px wide -> 260 - 146 - 88 = 26 < 76)
        let narrow = WindowFrameInput {
            frame_left: 10,
            frame_top: 10,
            frame_right: 270,
            frame_bottom: 500,
            client_top: 41,
            dpi: 96,
            is_visible: true,
            is_minimized: false,
        };
        assert!(!compute_titlebar_overlay_placement(narrow, "PLR110").visible);
    }

    #[test]
    fn cjk_title_reserves_more_width_than_ascii_and_clamps_to_45_percent() {
        let w_cjk = estimate_title_width_logical("微信投屏");
        let w_ascii = estimate_title_width_logical("PLR110");
        assert!(w_cjk > w_ascii);
        assert_eq!(w_cjk, 56.0);

        let input = WindowFrameInput {
            frame_left: 0,
            frame_top: 0,
            frame_right: 500,
            frame_bottom: 900,
            client_top: 32,
            dpi: 96,
            is_visible: true,
            is_minimized: false,
        };
        let p_cjk = compute_titlebar_overlay_placement(input, "微信投屏");
        let p_ascii = compute_titlebar_overlay_placement(input, "PLR110");
        assert!(p_cjk.visible && p_ascii.visible);
        assert!(p_cjk.x > p_ascii.x);

        // Very long title gets clamped to 45% of frame width (225px on 500px window)
        let p_long = compute_titlebar_overlay_placement(
            input,
            "非常非常长的设备名称用来测试标题宽度上限",
        );
        assert!(p_long.visible);
        assert_eq!(p_long.x, 225);
        assert_eq!(p_long.width, 500 - 146 - 225);
    }

    #[test]
    fn overlay_label_and_query_encoding() {
        assert_eq!(
            overlay_window_label("sess-1733624730123-1"),
            "overlay-sess-1733624730123-1"
        );
        assert_eq!(percent_encode_query("PLR110"), "PLR110");
        assert_eq!(
            percent_encode_query("微信 投屏"),
            "%E5%BE%AE%E4%BF%A1%20%E6%8A%95%E5%B1%8F"
        );
    }
}
