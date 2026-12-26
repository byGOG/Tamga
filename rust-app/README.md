# Tamga — Rust geçişi (önizleme)

Mevcut Tamga 1.x PowerShell/WPF sürümü değişmeden çalışır. Bu klasör Rust + Tauri 2 + TypeScript (Vite) ile ayrı bir Windows 10/11 önizlemesidir. Tam özellik eşdeğerliği henüz yoktur.

## Çalıştırma (Windows)

Ön koşullar: Rust stable (MSVC), Visual Studio C++ Build Tools (MSVC ve Windows SDK), WebView2 Runtime, Node.js 22+. Paket yönetimi için WinGet gerekir. Yönetici olarak açmak gerekmez.

```powershell
cd rust-app
npm ci
npm run tauri -- dev
```

Derlemek için `npm run tauri -- build --no-bundle`. NSIS paketini üretmek için `npm run tauri -- build`. Tam Windows derleme doğrulaması CI'da yapılır; önizleme üretim sürümü değildir.

## v0.3.2 paket işlemleri

- Mevcut kök `catalog.json` doğrudan Rust ikilisine gömülür; şema 1, kategoriler, açıklamalar, paket kimlikleri, ek paketler, site eşlemeleri, renk ve logo anahtarları korunur.
- 154 kayıt / 21 kategori kaynakta mevcut; arama, filtre, seçim, HTTPS resmi siteleri ve yerel marka logoları. Logolar mevcut logos.json, vendor PNG dosyaları ve iki eski gömülü görselden derlemede hazırlanır; ağ isteği gerekmez. `scripts/legacy-extras.json` önceki Tamga.ps1 içindeki DiskGenius ve YouTube Auto HD + FPS görsellerini korur; `logo-overrides.json` eski vendor eşlemelerinden taşındı.
- Kurulum/güncelleme/kaldırma/indirme için katalogdan doğrulanan argüman planı. WinGet ve msstore ayrımı, Notepad++ kimliği, ek paketler ve tam kimlik eşleşmesi.
- WinGet açılışta ve F5 ile taranır; tam paket kimliği eşleşmesi, kurulu/güncelleme durumu, güncelleme merkezi, paket ayrıntıları ve kaynak bilgisi gösterilir. Eksik veya tanınmayan çıktı belirsiz bırakılır. Kaynak anlaşmaları otomatik kabul edilmez. Start Menu kısayolu bulunduğunda kurulu uygulama açılabilir; paketler yalnızca açık onayla değiştirilir. Güvenlik merkezi UAC ve pozitif yeniden başlatma sinyallerini gösterir; Defender ve UAC sayfaları Windows üzerinden açılır. Defender koruma durumu ölçülmez.
- **Kurulum, güncelleme ve kaldırma gerçek değişiklik yapar.** Önbelleğe indir seçeneği yükleyiciyi kurmadan kaydeder. Katalog betikleri çalıştırılmaz. Uygulama verisi katalogdan gelir; frontend serbest EXE, URL, kaynak, argüman veya dosya yolu gönderemez.
- Önizleme, kurulu sürümün otomatik güncelleme/başlatıcı akışlarına bağlanmaz. Aynı repo içindeki eski dosyalara dokunulmamıştır.

## Test

```powershell
cargo test --locked --manifest-path core/Cargo.toml
npm run build
```

Testler gerçek katalog ve saf argüman üretimini kontrol eder. WinGet veya paket işlemi başlatmaz. Windows CI yalnızca derler; EXE'yi çalıştırmaz. Özellik envanteri ve sonraki aşamalar: [MIGRATION.md](MIGRATION.md).

Sol panelde yalnızca kategoriler kaydırılır; sistem araçları altta sabit kalır. Yalnızca Windows Update veya CBS yeniden başlatma işareti varsa Güvenlik Merkezi içinde gösterilir. Windows kayıtları değiştirilmez.

Güncelleme Merkezi, WinGet'in sürüm bilgisi olan güncellemelerini ve kurulu sürümü bilinmeyen paketleri ayrı gösterir. Sürümü belirsiz paketler kesin güncelleme sayısına eklenmez. Özet kartlar ve filtreler yalnızca tarama verisini kullanır. Ön yüz sınıflandırma testleri: `npm test`.

## Paket merkezi

Arama tüm kategorilerde çalışır ve Türkçe karakterlerin ASCII karşılıklarını da kabul eder. Liste veya kart tercihi cihazda saklanır. Durum filtreleri geçerli arama ve kategoriye uygulanır. İlk açılışta toplu tarama yapılır. Eksik sonuçlarda eşleşmeyen WinGet paketleri arka planda ikişer ikişer sorgulanır. Sorgu hataları belirsiz kalır. Panel dışına tıklamak veya Esc tuşuna basmak ayrıntıları ve açılır pencereleri kapatır. "Kurulu değil" sonucu o kaynakta eşleşme bulunmadığını belirtir. Elle taşınmış veya farklı kaynaklardan edinilmiş kopyalar algılanmayabilir. F5 veya yenile düğmesi önbelleği atlar. Son tam taramadan itibaren bir saat boyunca açılışta yerel paket listesi kullanılır. Paket adları ve sürümler bu kullanıcı profilinde tutulur. Son tarama saati alt çubukta gösterilir. Katalog değişirse veya kayıt bozulursa açılışta yeniden taranır. Eksik sonuçlar belirsiz kalır. Tamga dışında yapılan değişiklikleri hemen görmek için F5 kullanın. Güvenlik Merkezi son taramadaki değerleri gösterir.

Tarayıcı testi, derlenmiş ön yüzü örnek WinGet yanıtlarıyla çalıştırır. Gerçek paket işlemi başlatmaz.

### İşlem akışı

Tarama bitince uygulamaları seçip Kur veya Önbelleğe indir düğmesini kullanın. Güncelleme Merkezi seçilenleri günceller. Kart üzerindeki çöp kutusu tek uygulamayı kaldırmak için plan açar. WinGet komutu, standart çıktı ve hata mesajları salt okunur bir panelde gösterilir. Panel gizlenirse alt çubuktan yeniden açılabilir.

İndirilen dosyalar %LOCALAPPDATA%\Tamga\packages altında paket kimliğine göre ayrılır. WinGet başarı kodu ve klasörde boş olmayan dosya aranır. Tamga ayrıca bir imza doğrulaması yapmaz. Önbellekten çevrimdışı kurulum sunulmaz. Uygun olmayan seçimler atlanır. Ek paketler dahil listeyi inceleyin. Windows onayında varsayılan yanıt Hayır'dır. Son onaydan önce WinGet paketlerde değişiklik yapmaz.

Kuyruk seri ilerler. Tamga kaynak veya paket sözleşmelerini kendiliğinden kabul etmez. Anlaşma gereken paketler başarısız olabilir. WinGet veya yükleyici yönetici izni isteyebilir. Kalanları durdur düğmesi çalışan paketin bitmesini bekler. Pencereyi gizlemek kuyruğu durdurmaz. İlk hata ya da doğrulanamayan sonuç kalan işlemleri durdurur. Önceki değişiklikler geri alınmaz. İşlem sonrasında yalnızca işlem gören katalog paketlerinin durumu yenilenir. Bu yenileme tam tarama süresini uzatmaz.

Kartın adına, logosuna veya boş bölümüne tıklamak seçimi değiştirir. Düğmeler ve onay kutusu bağımsız çalışır. Güncelleme Merkezi'nde **Bu sürümü gizle** sunulan sürümü sayaçtan ve güncelleme seçiminden çıkarır. **Gizlenenler → Yeniden göster** ile geri alınabilir. Tercih yereldir ve farklı bir sürüm sunulduğunda yeni güncelleme görünür.
