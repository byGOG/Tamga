# Tamga — Rust geçişi (önizleme)

Mevcut Tamga 1.x PowerShell/WPF sürümü değişmeden çalışır. Bu klasör Rust + Tauri 2 + TypeScript (Vite) ile ayrı bir Windows 10/11 önizlemesidir. Tam özellik eşdeğerliği henüz yoktur.

## Çalıştırma (Windows)

Ön koşullar: Rust stable (MSVC), Visual Studio C++ Build Tools (MSVC ve Windows SDK), WebView2 Runtime, Node.js 22+. WinGet, yalnızca isteğe bağlı sorgular için gerekir. Yönetici olarak açmak gerekmez.

```powershell
cd rust-app
npm ci
npm run tauri -- dev
```

Derlemek için `npm run tauri -- build --no-bundle`. NSIS paketini üretmek için `npm run tauri -- build`. Tam Windows derleme doğrulaması CI'da yapılır; önizleme üretim sürümü değildir.

## İlk aşamanın kapsamı

- Mevcut kök `catalog.json` doğrudan Rust ikilisine gömülür; şema 1, kategoriler, açıklamalar, paket kimlikleri, ek paketler, site eşlemeleri, renk ve logo anahtarları korunur.
- 154 kayıt / 21 kategori kaynakta mevcut; arama, filtre, seçim, HTTPS resmi siteleri ve yerel marka logoları. Logolar mevcut logos.json, vendor PNG dosyaları ve iki eski gömülü görselden derlemede hazırlanır; ağ isteği gerekmez. `scripts/legacy-extras.json` önceki Tamga.ps1 içindeki DiskGenius ve YouTube Auto HD + FPS görsellerini korur; `logo-overrides.json` eski vendor eşlemelerinden taşındı.
- Kurulum/güncelleme/kaldırma/indirme için katalogdan doğrulanan argüman planı. WinGet ve msstore ayrımı, Notepad++ kimliği, ek paketler ve tam kimlik eşleşmesi.
- WinGet sürümü, kurulu paketler ve güncellemeler yalnızca kullanıcı isteğiyle ham sonuç olarak görüntülenir. WinGet alias yoksa anlaşılır hata gösterilir. Kaynak anlaşmaları otomatik kabul edilmez.
- **Paket değişiklikleri ve PowerShell betikleri çalıştırılmaz.** Önizleme komutları Rust'ta planlanır, UI'ya sadece gösterim için gönderilir; komut/shell yürütme IPC'si yoktur. Uygulama verisi katalogdan gelir; frontend serbest EXE, URL, kaynak, argüman veya dosya yolu gönderemez.
- Önizleme, kurulu sürümün otomatik güncelleme/başlatıcı akışlarına bağlanmaz. Aynı repo içindeki eski dosyalara dokunulmamıştır.

## Test

```powershell
cargo test --locked --manifest-path core/Cargo.toml
npm run build
```

Testler gerçek katalog ve saf argüman üretimini kontrol eder. WinGet veya paket işlemi başlatmaz. Windows CI yalnızca derler; EXE'yi çalıştırmaz. Özellik envanteri ve sonraki aşamalar: [MIGRATION.md](MIGRATION.md).
