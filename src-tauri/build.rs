fn main() {
    tauri_build::build();

    // Copie les binaires embarqués (aria2c.exe, PresentMon.exe) dans target/<profile>/
    let profile = std::env::var("PROFILE").unwrap_or_else(|_| "debug".into());
    let manifest_dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let target_dir = manifest_dir
        .parent()
        .map(|p| p.join("src-tauri").join("target").join(&profile))
        .unwrap_or_else(|| manifest_dir.join("target").join(&profile));

    for bin_name in ["aria2c.exe", "PresentMon.exe"] {
        let src = manifest_dir.join("binaries").join(bin_name);
        if src.exists() {
            let dst = target_dir.join(bin_name);
            if let Err(e) = std::fs::copy(&src, &dst) {
                if e.kind() != std::io::ErrorKind::PermissionDenied {
                    println!("cargo:warning=Impossible de copier {bin_name}: {e}");
                }
            } else {
                println!("cargo:warning={bin_name} copié dans {}", dst.display());
            }
        } else {
            println!("cargo:warning={bin_name} introuvable dans binaries/");
        }
    }
}
