use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{image::Image, AppHandle, Manager};

pub const ICON_SIZE: u32 = 64;

fn icons_cache_dir(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?.join("icons");
    fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

fn cache_key_for_exe(exe_path: &Path) -> Option<String> {
    let meta = fs::metadata(exe_path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let size = meta.len();
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let normalized = exe_path.to_string_lossy().to_lowercase();
    let mut hasher = Sha256::new();
    hasher.update(normalized.as_bytes());
    hasher.update(b"|");
    hasher.update(size.to_le_bytes());
    hasher.update(b"|");
    hasher.update(mtime.to_le_bytes());
    let digest = hasher.finalize();

    let mut hex = String::with_capacity(24);
    for b in &digest[..12] {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Some(hex)
}

fn load_cached_png(path: &Path) -> Option<Vec<u8>> {
    let file = File::open(path).ok()?;
    let decoder = png::Decoder::new(BufReader::new(file));
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    if info.width != ICON_SIZE
        || info.height != ICON_SIZE
        || info.color_type != png::ColorType::Rgba
    {
        return None;
    }
    let needed = (ICON_SIZE * ICON_SIZE * 4) as usize;
    if info.buffer_size() < needed {
        return None;
    }
    buf.truncate(needed);
    Some(buf)
}

fn save_cached_png(path: &Path, rgba: &[u8]) -> Option<()> {
    let file = File::create(path).ok()?;
    let mut encoder = png::Encoder::new(BufWriter::new(file), ICON_SIZE, ICON_SIZE);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(rgba).ok()?;
    Some(())
}

fn resize_rgba_bilinear(src: &[u8], src_w: u32, src_h: u32, dst_w: u32, dst_h: u32) -> Vec<u8> {
    if src_w == dst_w && src_h == dst_h {
        return src.to_vec();
    }
    let mut dst = vec![0u8; (dst_w * dst_h * 4) as usize];
    if src_w == 0 || src_h == 0 || dst_w == 0 || dst_h == 0 {
        return dst;
    }

    let x_scale = if dst_w > 1 {
        (src_w as f32 - 1.0) / (dst_w as f32 - 1.0)
    } else {
        0.0
    };
    let y_scale = if dst_h > 1 {
        (src_h as f32 - 1.0) / (dst_h as f32 - 1.0)
    } else {
        0.0
    };

    for dy in 0..dst_h {
        let sy = dy as f32 * y_scale;
        let y0 = sy.floor() as u32;
        let y1 = (y0 + 1).min(src_h - 1);
        let fy = sy - y0 as f32;

        for dx in 0..dst_w {
            let sx = dx as f32 * x_scale;
            let x0 = sx.floor() as u32;
            let x1 = (x0 + 1).min(src_w - 1);
            let fx = sx - x0 as f32;

            let i00 = ((y0 * src_w + x0) * 4) as usize;
            let i10 = ((y0 * src_w + x1) * 4) as usize;
            let i01 = ((y1 * src_w + x0) * 4) as usize;
            let i11 = ((y1 * src_w + x1) * 4) as usize;
            let out = ((dy * dst_w + dx) * 4) as usize;

            for c in 0..4 {
                let top = src[i00 + c] as f32 * (1.0 - fx) + src[i10 + c] as f32 * fx;
                let bot = src[i01 + c] as f32 * (1.0 - fx) + src[i11 + c] as f32 * fx;
                let val = top * (1.0 - fy) + bot * fy;
                dst[out + c] = val.round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    dst
}

#[cfg(windows)]
mod win32 {
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::ptr::null_mut;

    type Hicon = *mut c_void;
    type Hbitmap = *mut c_void;
    type Hdc = *mut c_void;
    type Hgdiobj = *mut c_void;

    #[repr(C)]
    struct IconInfo {
        f_icon: i32,
        x_hotspot: u32,
        y_hotspot: u32,
        hbm_mask: Hbitmap,
        hbm_color: Hbitmap,
    }

    #[repr(C)]
    struct Bitmap {
        bm_type: i32,
        bm_width: i32,
        bm_height: i32,
        bm_width_bytes: i32,
        bm_planes: u16,
        bm_bits_pixel: u16,
        bm_bits: *mut c_void,
    }

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    struct ShFileInfoW {
        h_icon: Hicon,
        i_icon: i32,
        dw_attributes: u32,
        sz_display_name: [u16; 260],
        sz_type_name: [u16; 80],
    }

    const BI_RGB: u32 = 0;
    const DIB_RGB_COLORS: u32 = 0;
    const SHGFI_ICON: u32 = 0x0000_0100;
    const SHGFI_LARGEICON: u32 = 0x0000_0000;

    #[link(name = "user32")]
    extern "system" {
        fn PrivateExtractIconsW(
            sz_file_name: *const u16,
            n_icon_index: i32,
            cx_icon: i32,
            cy_icon: i32,
            phicon: *mut Hicon,
            piconid: *mut u32,
            n_icons: u32,
            flags: u32,
        ) -> u32;
        fn GetIconInfo(h_icon: Hicon, p_icon_info: *mut IconInfo) -> i32;
        fn DestroyIcon(h_icon: Hicon) -> i32;
        fn GetDC(h_wnd: *mut c_void) -> Hdc;
        fn ReleaseDC(h_wnd: *mut c_void, h_dc: Hdc) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn GetObjectW(h: Hgdiobj, c: i32, pv: *mut c_void) -> i32;
        fn GetDIBits(
            hdc: Hdc,
            hbm: Hbitmap,
            start: u32,
            c_lines: u32,
            lpv_bits: *mut c_void,
            lpbmi: *mut BitmapInfoHeader,
            usage: u32,
        ) -> i32;
        fn DeleteObject(ho: Hgdiobj) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHGetFileInfoW(
            psz_path: *const u16,
            dw_file_attributes: u32,
            psfi: *mut ShFileInfoW,
            cb_file_info: u32,
            u_flags: u32,
        ) -> usize;
    }

    fn read_bitmap_bgra(hdc: Hdc, hbm: Hbitmap, width: i32, height: i32) -> Option<Vec<u8>> {
        let mut bi = BitmapInfoHeader {
            bi_size: size_of::<BitmapInfoHeader>() as u32,
            bi_width: width,
            bi_height: -height, // top-down
            bi_planes: 1,
            bi_bit_count: 32,
            bi_compression: BI_RGB,
            bi_size_image: 0,
            bi_x_pels_per_meter: 0,
            bi_y_pels_per_meter: 0,
            bi_clr_used: 0,
            bi_clr_important: 0,
        };
        let mut buf = vec![0u8; (width as usize) * (height as usize) * 4];
        let lines = unsafe {
            GetDIBits(
                hdc,
                hbm,
                0,
                height as u32,
                buf.as_mut_ptr() as *mut c_void,
                &mut bi,
                DIB_RGB_COLORS,
            )
        };
        if lines == 0 {
            return None;
        }
        Some(buf)
    }

    pub fn extract_icon_rgba(exe_path: &Path, target_size: u32) -> Option<(Vec<u8>, u32, u32)> {
        let wide: Vec<u16> = exe_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let mut hicon: Hicon = null_mut();
        let mut icon_id: u32 = 0;

        let count = unsafe {
            PrivateExtractIconsW(
                wide.as_ptr(),
                0,
                target_size as i32,
                target_size as i32,
                &mut hicon,
                &mut icon_id,
                1,
                0,
            )
        };

        if count == 0 || count == u32::MAX || hicon.is_null() {
            let mut shfi = ShFileInfoW {
                h_icon: null_mut(),
                i_icon: 0,
                dw_attributes: 0,
                sz_display_name: [0; 260],
                sz_type_name: [0; 80],
            };
            let res = unsafe {
                SHGetFileInfoW(
                    wide.as_ptr(),
                    0,
                    &mut shfi,
                    size_of::<ShFileInfoW>() as u32,
                    SHGFI_ICON | SHGFI_LARGEICON,
                )
            };
            if res == 0 || shfi.h_icon.is_null() {
                return None;
            }
            hicon = shfi.h_icon;
        }

        let mut info = IconInfo {
            f_icon: 0,
            x_hotspot: 0,
            y_hotspot: 0,
            hbm_mask: null_mut(),
            hbm_color: null_mut(),
        };

        let ok = unsafe { GetIconInfo(hicon, &mut info) };
        if ok == 0 {
            unsafe { DestroyIcon(hicon) };
            return None;
        }

        let result = (|| {
            if info.hbm_color.is_null() {
                return None;
            }
            let mut bmp = Bitmap {
                bm_type: 0,
                bm_width: 0,
                bm_height: 0,
                bm_width_bytes: 0,
                bm_planes: 0,
                bm_bits_pixel: 0,
                bm_bits: null_mut(),
            };
            let got = unsafe {
                GetObjectW(
                    info.hbm_color,
                    size_of::<Bitmap>() as i32,
                    &mut bmp as *mut Bitmap as *mut c_void,
                )
            };
            if got == 0 || bmp.bm_width <= 0 || bmp.bm_height <= 0 {
                return None;
            }

            let w = bmp.bm_width;
            let h = bmp.bm_height;
            let hdc = unsafe { GetDC(null_mut()) };
            if hdc.is_null() {
                return None;
            }

            let mut color = match read_bitmap_bgra(hdc, info.hbm_color, w, h) {
                Some(buf) => buf,
                None => {
                    unsafe { ReleaseDC(null_mut(), hdc) };
                    return None;
                }
            };

            let all_zero_alpha = color.chunks_exact(4).all(|px| px[3] == 0);
            if all_zero_alpha && !info.hbm_mask.is_null() {
                if let Some(mask) = read_bitmap_bgra(hdc, info.hbm_mask, w, h) {
                    for (px, mpx) in color.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
                        px[3] = if mpx[0] == 0 && mpx[1] == 0 && mpx[2] == 0 {
                            255
                        } else {
                            0
                        };
                    }
                } else {
                    for px in color.chunks_exact_mut(4) {
                        px[3] = 255;
                    }
                }
            }

            unsafe { ReleaseDC(null_mut(), hdc) };

            // BGRA -> RGBA
            for px in color.chunks_exact_mut(4) {
                px.swap(0, 2);
            }

            Some((color, w as u32, h as u32))
        })();

        unsafe {
            if !info.hbm_color.is_null() {
                DeleteObject(info.hbm_color);
            }
            if !info.hbm_mask.is_null() {
                DeleteObject(info.hbm_mask);
            }
            DestroyIcon(hicon);
        }

        result
    }
}

pub fn get_tray_game_icon(app: &AppHandle, exe_path: &str) -> Option<Image<'static>> {
    let trimmed = exe_path.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = Path::new(trimmed);
    if !path.is_file() {
        return None;
    }

    let cache_path = icons_cache_dir(app)
        .zip(cache_key_for_exe(path))
        .map(|(dir, key)| dir.join(format!("{key}.png")));

    if let Some(ref cp) = cache_path {
        if cp.is_file() {
            if let Some(rgba) = load_cached_png(cp) {
                return Some(Image::new_owned(rgba, ICON_SIZE, ICON_SIZE));
            }
        }
    }

    #[cfg(windows)]
    {
        let (raw, w, h) = win32::extract_icon_rgba(path, ICON_SIZE)?;
        let rgba = resize_rgba_bilinear(&raw, w, h, ICON_SIZE, ICON_SIZE);
        if let Some(ref cp) = cache_path {
            let _ = save_cached_png(cp, &rgba);
        }
        return Some(Image::new_owned(rgba, ICON_SIZE, ICON_SIZE));
    }

    #[cfg(not(windows))]
    {
        None
    }
}
