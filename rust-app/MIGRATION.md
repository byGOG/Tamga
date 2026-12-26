# Tamga 1.x → Rust geçiş envanteri

Referans: main @ 32d7367503dd784c1644f933210bd4fcd288d8a8, Tamga.ps1 (5.004 satır, 381.771 bayt), version.json 1.2.11. Katalog 154 kayıt: 96 WinGet (Store dahil), 48 URL, 10 PowerShell; 21 kategori. README'de 148 yazıyor; gerçek katalog esas alındı. Mevcut dalın kaynak dosyaları korunacak.

| Mevcut bileşen / fonksiyonlar | Aşama 1 (bu PR) | Tam eşdeğerlik için sonraki iş |
| --- | --- | --- |
| XAML, TamgaWindowLayout, DPI/Mica, WPF erişilebilirlik | Tauri pencere, koyu tema, etiketli kontroller | DWM, ekran okuyucu canlı duyuruları, odak ve F1/F5/Ctrl kısayolları |
| Import-TamgaCatalog, resmi site, Get-TamgaLogoCatalog | Şema 1 gömülü, doğrulama, HTTPS açma, tüm kayıtlar, LogoKey ve yerel marka logoları. uBlock Origin, TWP, Firefox Relay, WinRAR, Proton VPN ve Yahoo Mail simgeleri Rust dizininde | Katalog/marka verisi ağ yenileme ve atomik cache |
| Update-AppList, Set-ActiveCategory, arama/çoklu seçim | Türkçe arama, liste/kart görünümü, yalnızca kurulu olmayan paketleri seçme, ayrı güncelleme seçimi, onay rozeti ve kategoriler arası logolu seçim paneli, fareyle veya klavye odağıyla uygulama açıklaması ve işlem önizlemesi, kategori, çoklu seçim, görünenleri seçme, Web ve Betik filtreleri, durum filtreleri ve rozetleri | Kart taşması ve görünüm geçişi üç pencere boyutunda test edilir. Sonraki iş: yüksek DPI kontrolü |
| Resolve-WingetExecutable | WindowsApps alias; komut satırı araması yok | App Installer paket konumunu güvenli WinRT/Windows API ile bulma, eksik alias onarım akışı |
| Start/Complete-SystemScan, ConvertFrom-WingetUpgradeOutput | Açılış/F5 taraması, EN/TR tablo ayrıştırma, eksik sonuçlarda iki eşzamanlı tam kimlik sorgusu, belirsiz durum, 1 saatlik açılış önbelleği ve paket işlemi sonrası hedefli yenileme, F5 ile zorunlu yenileme | WinGet API veya daha kapsamlı yerel dil/Unicode testleri |
| Invoke-WingetSearchInTerminal, Show-AppDetail, Get-AppDetail* | Ayrıntı panelinde WinGet sürümü, teknik bilgiler ve ham çıktı. Hakkında bölümünde yalnızca uygulama ve kategori sayıları katalog özeti olarak gösterilir | Harici paket araması ve daha kapsamlı metadata yerelleştirmesi |
| Start-NextInstall, Get-PackageOperationArguments, Initialize-MicrosoftStoreSource, Add-RequiredPackageDependencies | v0.3.0 katalog kaynaklı paket işlemleri, Windows onayı, ek paket listesi | kaynak anlaşmaları, Store retry, ek paket sürümü/skip doğrulaması, WebView2 bağımlılığı, etkileşimli fallback |
| Start-InstallQueueExecution, Complete-InstallQueue, Test-PackageOperationApplied | Aktif paket ve sonuç satırlarında yerel logolar, renkli canlı WinGet komutu, ilerleme, uyarı, hata ve sonuç satırları, seri kuyruk, kalanları durdurma, durum doğrulama, ilerleme, hata ve çıkış kodu | Discord pencere watcher değerlendirmesi |
| Request-AppUninstall | Açık kaldırma onayı, tam kimlik, sonuç ve tarama | Sandbox doğrulaması |
| Save-TamgaOfflineReceipt, paket indirme | v0.3.1 onaylı WinGet indirme kuyruğu, paket başına klasör ve boş dosya kontrolü | Makbuz, ek doğrulama ve çevrimdışı kurulum |
| Set-UpdateCenterPackages, Start-NextUpdate | Güncelleme merkezi, sürümler, sürüm bazlı gizleme ve geri alma, katalog içi güncelleme ve katalog dışı salt okunur kayıtlar | Katalog dışı seçim ve seri yürütme |
| Start-SecurityScan, Test-TamgaPendingReboot | Güvenlik Merkezi ve kayıt defteri taraması kaldırıldı. Defender ve UAC kısayolları korundu. WinGet durumu, sürüm denetimi ve yardım adımları eklendi. | Windows üzerinde canlı doğrulama |
| Resolve-TamgaLaunchTarget, Start-TamgaInstalledApp | Başlat menüsünde eşleşen uygulama kısayolunu açma | Registry/AppUserModelID kapsamı ve özel alias çözümleme |
| Invoke-TamgaCatalogCommand | PowerShell kayıtları site olarak görüntülenir, komut saklanır ama UI'ya verilmez | İncelenmiş/izinli, açıkça onaylı işlem politikası; uzaktan betik otomatik yürütülmez |
| Save/Import-FailedOperations, Failure Center | Henüz yok | Kalıcı hata geçmişi, retry, güvenli log |
| Get-TamgaLocalVersion, Start/Complete-TamgaSelfUpdate, install.ps1, .bat | Ayrı sürüm ve build | İmzalı artifact + güncelleme doğrulama, rollback; mevcut 1.x kullanıcıları için geçiş tasarımı |
| Set-WingetCardState, Save-TamgaFile, Confirm-TamgaHash | WinGet yoksa hata | Microsoft resmi App Installer, mimari, hash/imza ve kullanıcı onayı; Sandbox matrisi |
| Test-Tamga.ps1, Test-CatalogHealth.ps1, Test-TamgaBootstrap.ps1, mevcut CI | Eski testler aynen; yeni Rust ve Windows derleme CI | Mock işlem runner, TR/EN parse fixtures, UI smoke, gerçek Windows 10/11/Sandbox manuel testleri |

## Güvenlik ve yayın kapıları

- Komut tipi, kimlik ve kaynak Rust tarafında seçilir. Ham shell, `cmd /C`, PowerShell `iex`, rastgele parametre ve yükseltilmiş sürekli süreç kullanılmaz.
- v0.3.0 sürümünde kurulum, yükseltme ve kaldırma için Windows onayı gerekir. Salt okunur komutlar için de anlaşmalar otomatik kabul edilmez.
- Önbelleğe indirme de açık Windows onayı gerektirir. Paket testleri örnek WinGet yanıtlarıyla çalışır.
- Yeni binary ve katalog dağıtımından önce Windows 10/11 testleri, dependency lock dosyaları, imzalı sürüm ve geri dönüş planı. Eski bootstrapper ve main korunur; özellik matrisi tamamlanana kadar merge/release önerilmez.

## Test durumu

Saf Rust testleri ve Windows derleme workflow'u eklendi. CI, gerçek paket kurma/kaldırma/indirme komutu çalıştırmaz. Windows çalışma zamanı ve paket eşdeğerliği bu ilk aşamada doğrulanmış sayılmaz.
