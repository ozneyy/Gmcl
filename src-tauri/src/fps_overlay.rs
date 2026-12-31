use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum OverlayPosition {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

impl Default for OverlayPosition {
    fn default() -> Self {
        Self::TopLeft
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum OverlayMode {
    Minimal,
    Detailed,
}

impl Default for OverlayMode {
    fn default() -> Self {
        Self::Minimal
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum OverlayScope {
    Gmcl,
    All,
}

impl Default for OverlayScope {
    fn default() -> Self {
        Self::Gmcl
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum OverlayFontSize {
    Sm,
    Md,
    Lg,
}

impl Default for OverlayFontSize {
    fn default() -> Self {
        Self::Md
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FpsOverlayConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub scope: OverlayScope,
    #[serde(default)]
    pub mode: OverlayMode,
    #[serde(default)]
    pub position: OverlayPosition,
    #[serde(default = "default_high_contrast")]
    pub high_contrast: bool,
    #[serde(default = "default_show_background")]
    pub show_background: bool,
    #[serde(default = "default_text_color")]
    pub text_color: String,
    #[serde(default)]
    pub font_size: OverlayFontSize,
    #[serde(default = "default_opacity")]
    pub opacity: u8,
    #[serde(default = "default_hotkey_enabled")]
    pub hotkey_enabled: bool,
}

fn default_high_contrast() -> bool {
    true
}
fn default_show_background() -> bool {
    true
}
fn default_text_color() -> String {
    "#74f058".to_string()
}
fn default_opacity() -> u8 {
    82
}
fn default_hotkey_enabled() -> bool {
    true
}

impl Default for FpsOverlayConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            scope: OverlayScope::Gmcl,
            mode: OverlayMode::Minimal,
            position: OverlayPosition::TopLeft,
            high_contrast: true,
            show_background: true,
            text_color: default_text_color(),
            font_size: OverlayFontSize::Md,
            opacity: 82,
            hotkey_enabled: true,
        }
    }
}

fn parse_hex_rgb(hex: &str) -> Option<(u8, u8, u8)> {
    let s = hex.trim().trim_start_matches('#');
    if s.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&s[0..2], 16).ok()?;
    let g = u8::from_str_radix(&s[2..4], 16).ok()?;
    let b = u8::from_str_radix(&s[4..6], 16).ok()?;
    Some((r, g, b))
}

#[derive(Debug, Clone, Default)]
pub struct OverlayRenderPayload {
    pub visible: bool,
    pub fps: f32,
    pub one_percent_low: f32,
    pub frametime_ms: f32,
    pub target_rect: Option<(i32, i32, i32, i32)>,
    pub config: FpsOverlayConfig,
}

#[cfg(windows)]
mod win32 {
    use super::*;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject, DrawTextW,
        GetDC, GetMonitorInfoW, MonitorFromWindow, ReleaseDC, SelectObject, SetBkMode,
        SetTextColor, AC_SRC_ALPHA, AC_SRC_OVER, ANTIALIASED_QUALITY, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET,
        DEFAULT_PITCH, DIB_RGB_COLORS, DT_CENTER, DT_NOCLIP, DT_SINGLELINE, DT_VCENTER,
        FF_DONTCARE, FW_BOLD, FW_SEMIBOLD, HBITMAP, HFONT, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
        OUT_DEFAULT_PRECIS, TRANSPARENT,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_NOREPEAT, MOD_SHIFT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
        GetSystemMetrics, PostMessageW, PostQuitMessage, RegisterClassW, SetWindowPos, ShowWindow,
        TranslateMessage, UpdateLayeredWindow, HWND_TOPMOST, MSG, SM_CXSCREEN, SM_CYSCREEN,
        SWP_NOACTIVATE, SWP_NOSIZE, SWP_SHOWWINDOW, SW_HIDE, ULW_ALPHA, WM_APP, WM_DESTROY,
        WM_HOTKEY, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
        WS_EX_TRANSPARENT, WS_POPUP,
    };

    const WM_APP_UPDATE: u32 = WM_APP + 1;
    const WM_APP_HOTKEY_CFG: u32 = WM_APP + 2;
    const WM_APP_QUIT: u32 = WM_APP + 3;
    const HOTKEY_ID: i32 = 0x474D; // "GM"
    const VK_F: u32 = 0x46;

    pub struct NativeOverlayHandle {
        hwnd_raw: Arc<AtomicIsize>,
        payload: Arc<Mutex<OverlayRenderPayload>>,
        user_hidden: Arc<AtomicBool>,
    }

    impl NativeOverlayHandle {
        pub fn spawn() -> Self {
            let hwnd_raw = Arc::new(AtomicIsize::new(0));
            let payload = Arc::new(Mutex::new(OverlayRenderPayload::default()));
            let user_hidden = Arc::new(AtomicBool::new(false));

            let hwnd_clone = hwnd_raw.clone();
            let payload_clone = payload.clone();
            let hidden_clone = user_hidden.clone();

            std::thread::Builder::new()
                .name("gmcl-fps-overlay".to_string())
                .spawn(move || {
                    run_overlay_loop(hwnd_clone, payload_clone, hidden_clone);
                })
                .expect("failed to spawn fps overlay thread");

            Self {
                hwnd_raw,
                payload,
                user_hidden,
            }
        }

        pub fn update(&self, new_payload: OverlayRenderPayload) {
            if let Ok(mut guard) = self.payload.lock() {
                *guard = new_payload;
            }
            let raw = self.hwnd_raw.load(Ordering::Acquire);
            if raw != 0 {
                unsafe {
                    let _ = PostMessageW(HWND(raw as *mut c_void), WM_APP_UPDATE, WPARAM(0), LPARAM(0));
                }
            }
        }

        pub fn sync_hotkey(&self, enabled: bool) {
            let raw = self.hwnd_raw.load(Ordering::Acquire);
            if raw != 0 {
                unsafe {
                    let _ = PostMessageW(
                        HWND(raw as *mut c_void),
                        WM_APP_HOTKEY_CFG,
                        WPARAM(if enabled { 1 } else { 0 }),
                        LPARAM(0),
                    );
                }
            }
        }

        pub fn set_user_hidden(&self, hidden: bool) {
            self.user_hidden.store(hidden, Ordering::Release);
            let raw = self.hwnd_raw.load(Ordering::Acquire);
            if raw != 0 {
                unsafe {
                    let _ = PostMessageW(HWND(raw as *mut c_void), WM_APP_UPDATE, WPARAM(0), LPARAM(0));
                }
            }
        }

        pub fn shutdown(&self) {
            let raw = self.hwnd_raw.load(Ordering::Acquire);
            if raw != 0 {
                unsafe {
                    let _ = PostMessageW(HWND(raw as *mut c_void), WM_APP_QUIT, WPARAM(0), LPARAM(0));
                }
            }
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_DESTROY {
            PostQuitMessage(0);
            return LRESULT(0);
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn run_overlay_loop(
        hwnd_raw: Arc<AtomicIsize>,
        payload: Arc<Mutex<OverlayRenderPayload>>,
        user_hidden: Arc<AtomicBool>,
    ) {
        unsafe {
            let class_name = w!("GmclFpsOverlayClass");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                lpszClassName: class_name,
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);

            let ex_style = WS_EX_LAYERED
                | WS_EX_TRANSPARENT
                | WS_EX_TOPMOST
                | WS_EX_NOACTIVATE
                | WS_EX_TOOLWINDOW;

            let hwnd = match CreateWindowExW(
                ex_style,
                class_name,
                w!("Gmcl FPS Overlay"),
                WS_POPUP,
                16,
                16,
                120,
                32,
                HWND::default(),
                None,
                None,
                None,
            ) {
                Ok(h) => h,
                Err(_) => return,
            };

            hwnd_raw.store(hwnd.0 as isize, Ordering::Release);

            let mut hotkey_registered = false;
            let mut msg = MSG::default();

            while GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool() {
                match msg.message {
                    WM_APP_QUIT => {
                        if hotkey_registered {
                            let _ = UnregisterHotKey(hwnd, HOTKEY_ID);
                        }
                        let _ = DestroyWindow(hwnd);
                        break;
                    }
                    WM_APP_HOTKEY_CFG => {
                        let want = msg.wParam.0 != 0;
                        if want && !hotkey_registered {
                            let mods = HOT_KEY_MODIFIERS(
                                (MOD_ALT | MOD_SHIFT | MOD_NOREPEAT).0,
                            );
                            if RegisterHotKey(hwnd, HOTKEY_ID, mods, VK_F).is_ok() {
                                hotkey_registered = true;
                            }
                        } else if !want && hotkey_registered {
                            let _ = UnregisterHotKey(hwnd, HOTKEY_ID);
                            hotkey_registered = false;
                        }
                    }
                    WM_HOTKEY => {
                        if msg.wParam.0 as i32 == HOTKEY_ID {
                            let prev = user_hidden.load(Ordering::Acquire);
                            user_hidden.store(!prev, Ordering::Release);
                            if let Ok(snap) = payload.lock().map(|g| g.clone()) {
                                render_and_position(hwnd, &snap, !prev);
                            }
                        }
                    }
                    WM_APP_UPDATE => {
                        let hidden = user_hidden.load(Ordering::Acquire);
                        if let Ok(snap) = payload.lock().map(|g| g.clone()) {
                            render_and_position(hwnd, &snap, hidden);
                        }
                    }
                    _ => {
                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }
            }

            hwnd_raw.store(0, Ordering::Release);
        }
    }

    unsafe fn render_and_position(
        hwnd: HWND,
        snap: &OverlayRenderPayload,
        user_hidden: bool,
    ) {
        if !snap.visible || user_hidden {
            let _ = ShowWindow(hwnd, SW_HIDE);
            return;
        }

        let fps_int = snap.fps.round().clamp(0.0, 9999.0) as u32;
        let low_int = snap.one_percent_low.round().clamp(0.0, 9999.0) as u32;
        let ms = snap.frametime_ms.clamp(0.0, 999.9);

        let text = match snap.config.mode {
            OverlayMode::Minimal => format!("{} FPS", fps_int),
            OverlayMode::Detailed => {
                format!("{} FPS  ·  1% {}  ·  {:.1} ms", fps_int, low_int, ms)
            }
        };

        let (font_px, width, height): (i32, i32, i32) = match (&snap.config.mode, &snap.config.font_size) {
            (OverlayMode::Minimal, OverlayFontSize::Sm) => (12, 76, 24),
            (OverlayMode::Minimal, OverlayFontSize::Md) => (14, 90, 28),
            (OverlayMode::Minimal, OverlayFontSize::Lg) => (17, 108, 34),
            (OverlayMode::Detailed, OverlayFontSize::Sm) => (12, 206, 26),
            (OverlayMode::Detailed, OverlayFontSize::Md) => (14, 236, 30),
            (OverlayMode::Detailed, OverlayFontSize::Lg) => (17, 280, 36),
        };

        let (anchor_left, anchor_top, anchor_right, anchor_bottom) =
            if let Some((l, t, r, b)) = snap.target_rect {
                (l, t, r, b)
            } else {
                let mut mi = MONITORINFO {
                    cbSize: size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
                if GetMonitorInfoW(hmon, &mut mi).as_bool() {
                    (
                        mi.rcMonitor.left,
                        mi.rcMonitor.top,
                        mi.rcMonitor.right,
                        mi.rcMonitor.bottom,
                    )
                } else {
                    (
                        0,
                        0,
                        GetSystemMetrics(SM_CXSCREEN),
                        GetSystemMetrics(SM_CYSCREEN),
                    )
                }
            };

        let margin = 14;
        let (x, y) = match snap.config.position {
            OverlayPosition::TopLeft => (anchor_left + margin, anchor_top + margin),
            OverlayPosition::TopRight => (anchor_right - width - margin, anchor_top + margin),
            OverlayPosition::BottomLeft => (anchor_left + margin, anchor_bottom - height - margin),
            OverlayPosition::BottomRight => {
                (anchor_right - width - margin, anchor_bottom - height - margin)
            }
        };

        let (tr, tg, tb): (u8, u8, u8) = parse_hex_rgb(&snap.config.text_color).unwrap_or_else(|| {
            if snap.config.high_contrast {
                (116, 240, 88)
            } else {
                (242, 244, 248)
            }
        });

        let bg_alpha = if snap.config.show_background {
            ((snap.config.opacity.clamp(25, 100) as f32 / 100.0) * 215.0) as u8
        } else {
            0
        };

        if let Some((mem_dc, bmp)) = create_pill_bitmap(
            width,
            height,
            font_px,
            &text,
            (tr, tg, tb),
            bg_alpha,
            snap.config.show_background,
        ) {
            let screen_dc = GetDC(HWND::default());
            let pt_dst = POINT { x, y };
            let sz = SIZE {
                cx: width,
                cy: height,
            };
            let pt_src = POINT { x: 0, y: 0 };
            let blend = BLENDFUNCTION {
                BlendOp: AC_SRC_OVER as u8,
                BlendFlags: 0,
                SourceConstantAlpha: 255,
                AlphaFormat: AC_SRC_ALPHA as u8,
            };

            let _ = UpdateLayeredWindow(
                hwnd,
                screen_dc,
                Some(&pt_dst),
                Some(&sz),
                mem_dc,
                Some(&pt_src),
                COLORREF(0),
                Some(&blend),
                ULW_ALPHA,
            );

            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                x,
                y,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOSIZE | SWP_SHOWWINDOW,
            );

            let _ = ReleaseDC(HWND::default(), screen_dc);
            let _ = DeleteObject(bmp);
            let _ = DeleteDC(mem_dc);
        }
    }

    /// Crée un DIB 32-bit BGRA prémultiplié contenant une pilule arrondie anti-aliasée
    /// (ou texte seul avec ombre portée si `show_background == false`) et le texte rendu avec alpha propre.
    unsafe fn create_pill_bitmap(
        width: i32,
        height: i32,
        font_px: i32,
        text: &str,
        text_rgb: (u8, u8, u8),
        bg_alpha: u8,
        show_background: bool,
    ) -> Option<(windows::Win32::Graphics::Gdi::HDC, HBITMAP)> {
        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let screen_dc = GetDC(HWND::default());
        let mem_dc = CreateCompatibleDC(screen_dc);
        let mask_dc = CreateCompatibleDC(screen_dc);

        let mut dst_bits: *mut c_void = std::ptr::null_mut();
        let dst_bmp = CreateDIBSection(mem_dc, &bmi, DIB_RGB_COLORS, &mut dst_bits, None, 0).ok()?;

        let mut mask_bits: *mut c_void = std::ptr::null_mut();
        let mask_bmp =
            CreateDIBSection(mask_dc, &bmi, DIB_RGB_COLORS, &mut mask_bits, None, 0).ok()?;

        let _ = ReleaseDC(HWND::default(), screen_dc);

        let _old_dst = SelectObject(mem_dc, dst_bmp);
        let old_mask = SelectObject(mask_dc, mask_bmp);

        // 1. Rendre le texte en blanc pur sur fond noir dans mask_dc pour obtenir sa couverture alpha
        let pixel_count = (width * height) as usize;
        let mask_slice = std::slice::from_raw_parts_mut(mask_bits as *mut u8, pixel_count * 4);
        mask_slice.fill(0);

        let font: HFONT = CreateFontW(
            -font_px,
            0,
            0,
            0,
            if text.len() <= 8 {
                FW_BOLD.0 as i32
            } else {
                FW_SEMIBOLD.0 as i32
            },
            0,
            0,
            0,
            DEFAULT_CHARSET.0 as u32,
            OUT_DEFAULT_PRECIS.0 as u32,
            CLIP_DEFAULT_PRECIS.0 as u32,
            ANTIALIASED_QUALITY.0 as u32,
            (DEFAULT_PITCH.0 | FF_DONTCARE.0) as u32,
            PCWSTR(w!("Segoe UI").as_ptr()),
        );
        let old_font = SelectObject(mask_dc, font);
        SetBkMode(mask_dc, TRANSPARENT);
        SetTextColor(mask_dc, COLORREF(0x00FFFFFF));

        let mut wide: Vec<u16> = text.encode_utf16().collect();
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: width,
            bottom: height,
        };
        DrawTextW(
            mask_dc,
            &mut wide,
            &mut rect,
            DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP,
        );

        let _ = SelectObject(mask_dc, old_font);
        let _ = DeleteObject(font);

        // 2. Composer la pilule arrondie + bordure 1px + texte alpha-blendé en BGRA prémultiplié
        let dst_slice = std::slice::from_raw_parts_mut(dst_bits as *mut u8, pixel_count * 4);
        let w_f = width as f32;
        let h_f = height as f32;
        let radius = 7.0f32;
        let half_w = w_f * 0.5;
        let half_h = h_f * 0.5;

        for py in 0..height {
            for px in 0..width {
                let idx = ((py * width + px) as usize) * 4;
                let text_cov = (mask_slice[idx + 1] as f32) / 255.0;

                let (mut out_r, mut out_g, mut out_b, mut out_a) = if show_background {
                    // Distance signée à un rectangle arrondi (SDF)
                    let dx = (px as f32 + 0.5 - half_w).abs() - (half_w - radius - 0.5);
                    let dy = (py as f32 + 0.5 - half_h).abs() - (half_h - radius - 0.5);
                    let outside = (dx.max(0.0).hypot(dy.max(0.0))) - radius;
                    let inside = dx.max(dy).min(0.0);
                    let sdf = outside + inside;

                    let shape_cov = (0.5 - sdf).clamp(0.0, 1.0);
                    if shape_cov <= 0.001 {
                        dst_slice[idx] = 0;
                        dst_slice[idx + 1] = 0;
                        dst_slice[idx + 2] = 0;
                        dst_slice[idx + 3] = 0;
                        continue;
                    }

                    let border_cov = if sdf > -1.2 && sdf <= 0.5 {
                        ((1.2 + sdf) / 1.2).clamp(0.0, 1.0) * 0.22
                    } else {
                        0.0
                    };

                    let bg_a = (bg_alpha as f32 / 255.0) * shape_cov;
                    let r = 11.0 * (1.0 - border_cov) + 255.0 * border_cov;
                    let g = 14.0 * (1.0 - border_cov) + 255.0 * border_cov;
                    let b = 20.0 * (1.0 - border_cov) + 255.0 * border_cov;
                    let a = (bg_a + border_cov * 0.45 * shape_cov).min(1.0);
                    (r, g, b, a)
                } else {
                    // Mode sans fond : ombre portée douce 1px pour lisibilité sur scènes claires
                    let mut shadow_cov = 0.0f32;
                    for &(ox, oy) in &[(-1, 0), (1, 0), (0, -1), (0, 1), (1, 1)] {
                        let sx = px - ox;
                        let sy = py - oy;
                        if sx >= 0 && sx < width && sy >= 0 && sy < height {
                            let sidx = ((sy * width + sx) as usize) * 4;
                            let sc = (mask_slice[sidx + 1] as f32) / 255.0;
                            if sc > shadow_cov {
                                shadow_cov = sc;
                            }
                        }
                    }
                    let sa = shadow_cov * 0.78;
                    (0.0, 0.0, 0.0, sa)
                };

                if text_cov > 0.005 {
                    let ta = text_cov;
                    out_r = text_rgb.0 as f32 * ta + out_r * (1.0 - ta);
                    out_g = text_rgb.1 as f32 * ta + out_g * (1.0 - ta);
                    out_b = text_rgb.2 as f32 * ta + out_b * (1.0 - ta);
                    out_a = (ta + out_a * (1.0 - ta)).min(1.0);
                }

                // Stockage BGRA prémultiplié requis par UpdateLayeredWindow
                dst_slice[idx] = (out_b * out_a).round().clamp(0.0, 255.0) as u8;
                dst_slice[idx + 1] = (out_g * out_a).round().clamp(0.0, 255.0) as u8;
                dst_slice[idx + 2] = (out_r * out_a).round().clamp(0.0, 255.0) as u8;
                dst_slice[idx + 3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
            }
        }

        let _ = SelectObject(mask_dc, old_mask);
        let _ = DeleteObject(mask_bmp);
        let _ = DeleteDC(mask_dc);

        Some((mem_dc, dst_bmp))
    }
}

#[cfg(windows)]
pub use win32::NativeOverlayHandle;

#[cfg(not(windows))]
pub struct NativeOverlayHandle;

#[cfg(not(windows))]
impl NativeOverlayHandle {
    pub fn spawn() -> Self {
        Self
    }
    pub fn update(&self, _new_payload: OverlayRenderPayload) {}
    pub fn sync_hotkey(&self, _enabled: bool) {}
    pub fn set_user_hidden(&self, _hidden: bool) {}
    pub fn shutdown(&self) {}
}
