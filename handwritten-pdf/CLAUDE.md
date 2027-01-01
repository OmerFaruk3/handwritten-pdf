# El yazısı projesi: yeni sohbetler buradan başlar

Kullanıcı Türkçe konuşuyor. Ona Türkçe ve teknik olmayan bir dille yaz.

## Önce oku

`PLAN.md`: hedef, kararlar, mimari, aşamalar. Kararlar tablosundaki "Kullanıcı" satırlarını kullanıcıya sormadan değiştirme.

## Şu anki durum

- A0 bitti: site PDF açıyor, sayfaları gösteriyor.
- A1 bitti: PDF'teki her karakter sembole çevriliyor, parçalı semboller birleşiyor, sitede sembol listesi ve sayfa üzerinde işaretleme var. Formül modelleri denendi, sonuç `PLAN.md` bölüm 6'da.
- A2 bitti: ekranda harf çizme, alfabe (cihazda saklanır, dosyaya kaydedilip yüklenir), rastgeleleştirme, aynı düzende el yazılı PDF indirme. Çizilmeyen semboller hazır yazıyla tamamlanır.
- A3 bitti: yazdırılabilir kâğıt şablonu, fotoğraftan veya taranmış PDF'ten harf okuma, gözden geçirme ekranı. Yalnızca üretilmiş fotoğraflarla denendi. Kullanıcı gerçek fotoğraf gönderirse önce onunla dene.
- A4 bitti: defter düzeni (çizgili, kareli, düz kâğıt), yazı boyu, bölümleri çıkarma ve sırasını değiştirme, defter PDF'i.
- Sırada A5: taranmış PDF. Başlamadan önce `PLAN.md` bölüm 6'daki lisans kararını kullanıcıya sor.

Her aşamanın sonunda bu bölümü ve `PLAN.md` içindeki durumu güncelle.

## Kod haritası

- `src/pdf/open.ts` PDF açma ve sayfa resmi. `src/pdf/encodings.ts` font kodlama adlarını pdf-lib ile okur (pdf.js bunları vermiyor).
- `src/symbols/` karakter → sembol. `identify.ts` ana giriş. `tex-fonts.json` üretilmiş dosyadır: elle değiştirme, `scripts/tex-fonts.ts` içindeki düzeltme listelerini değiştirip `node scripts/tex-fonts.ts` çalıştır (TeX Live gerekir).
- `src/scene/` `read.ts` sayfadaki işaretleri okur, `merge.ts` parçaları birleştirir, `inventory.ts` sembol listesini çıkarır. Her sembolde kimlik, gerçek mürekkep kutusu, taban çizgisi, boy, renk ve dış hat var.
- `src/hand/` el yazısı. `ink.ts` kalem yolu ve mürekkep, `alphabet.ts` bir sembolün çizimini bulur (sıra: kullanıcının çizimi, içinde kullanıcının parçası olan tarif, hazır set, tarif), `recipes.ts` türetme tarifleri, `write.ts` sahneyi sayfaya yazar, `store.ts` cihazda saklama ve dosya. `ready.json` üretilmiş dosyadır: `scripts/hazir-yazi.ts`.
- `src/paper/` kâğıt şablonu. `layout.ts` ölçüler ve kare kodun içeriği, `template.ts` yazdırılacak PDF, `load.ts` fotoğrafı açma, `find.ts` sayfayı fotoğrafta bulma, `read.ts` kutuları ve mürekkebi okuma, `trace.ts` mürekkepten kalem yolu. `layout.ts`, `SHEET` ve `wanted` basılmış şablonlarla bağlıdır: değişirse eski kâğıtlar okunamaz (testte sabitlendi).
- `src/notebook/` defter düzeni. `regions.ts` sayfayı şekil, tablo ve sütunlara ayırır, `rows.ts` satır ve kelimeleri, `blocks.ts` paragraf, başlık, madde, denklem bloklarını bulur, `words.ts` satır sonunda bölünen kelimeleri birleştirir, `story.ts` bütün sayfaları tek akışa dizer, `layout.ts` akışı deftere yerleştirir, `paper.ts` kâğıdın ölçüleri ve çizgileri. Çıktısı yine bir sahnedir: `writeScene` onu da olduğu gibi yazar.
- `src/pdf/strip.ts` eski yazıyı ve elle çizilecek çizgileri PDF'ten siler, `src/pdf/export.ts` el yazısını Type3 font olarak ekler (`writePdf` aynı düzen, `writeNotebook` defter).
- `src/document.ts` PDF'i açmaktan yazmaya kadar olan akış; hem site hem `scripts/cevir.ts` kullanır.
- `src/App.tsx`, `src/ui/`, `src/i18n.ts` arayüz ve metinler (Türkçe, İngilizce). `public/ornek.pdf` sitedeki örnek sayfa.

## Çalıştırma

- Kod, deponun içindeki `handwritten-pdf/` klasöründedir (kullanıcı klasörü olduğu gibi yükledi). Komutları orada çalıştır.
- `npm ci`: kurulum. Node 22.13 veya üstü gerekir.
- `npm test`: testler. `npm run build`: tip kontrolü ve derleme.
- `npm run goruntu`: siteyi derleyip Chromium'da kullanır (PDF açar, harf çizer, şablonu indirip doldurulmuş fotoğrafını yükler, PDF indirir), `.goruntu/` içine bilgisayar ve telefon ekran görüntülerini ve inen PDF'i koyar. Görünen bir şey değiştiyse çalıştır ve görüntülere gerçekten bak: taşma, üst üste binme, okunmayan yazı, yanlış işaretlenen sembol.
- `node scripts/incele.ts dosya.pdf [sayfa sayısı]`: bir PDF'in sembol dökümü; kayıp, tanınmayan ve birleşmemiş sembolleri yazar. Sembol koduna dokunduysan birkaç arXiv makalesinde çalıştır.
- `node scripts/cevir.ts girdi.pdf çıktı.pdf [harflerim.json] [--defter cizgili|kareli|duz] [--boy 8]`: PDF'i el yazısına çevirir, çıktıyı geri okuyup eksik sembol sayar. El yazısı, silme, yazma veya defter koduna dokunduysan çalıştır ve çıktıya gözle bak (`pdftoppm`).

## Teslim

Claude bu depoya yazamıyor: kullanıcının Claude kuruluşunda GitHub bağlantısı kapalı. Depo herkese açık olduğu için okunabiliyor. Aşama sonunda:

1. İçinde tek bir `handwritten-pdf/` klasörü olan temiz bir zip hazırla (`node_modules`, `dist`, `public/pdfjs`, `.goruntu` olmadan).
2. GitHub'daki son sürümün üzerine açıp `npm ci && npm test && npm run build` ile dene. Kullanıcının yüklemesi tam olarak bunu yapar.
3. Zip'i `handwritten-pdf-A5.zip` gibi adla kullanıcıya gönder. Kullanıcı zip'i **açmadan** https://github.com/OmerFaruk3/handwritten-pdf/upload/main sayfasına bırakır. Depodaki `.github/workflows/zip-ac.yml` görevi zip'i açar, kökteki eski dosyaları siler, `handwritten-pdf/` klasörünü yeniler. Görevin kopyası: `docs/zip-ac.yml`.
4. Site yayında olmadığı için yanında denenebilir sürüm de ver: `npm run build && node scripts/tek-dosya.ts el-yazisi-deneme.html`. Çift tıklayınca açılan, internetsiz çalışan tek dosyadır.

A2 ve A3 yüklemelerinde klasör sürüklenince dosyalar deponun köküne düz olarak yığıldı, `handwritten-pdf/` klasörü A1'de kaldı. Bu yüzden A4'ten beri zip yükleniyor. Yeni aşamaya başlarken önce depodaki hâle bak: `handwritten-pdf/` son aşamadaysa görev çalışmıştır. Çalışmamışsa kullanıcıya görevi ekletip eklemediğini sor; en güncel kod depodaki en yeni zip'in içindedir.

`.github/workflows` içindeki dosyaları görev değiştiremez; onlar GitHub'ın "yeni dosya" sayfasından eklenir (A6'da yayın dosyası da böyle).

## Denemelerden öğrenilenler

- pdf.js'te font adı (`font.name`) yalnızca `fontExtraProperties: true` ile gelir.
- Karakterin çizim yolu için `disableFontFace: true` gerekir; yol `commonObjs` içinde `<fontId>_path_<fontChar>` anahtarındadır. Her yol taban çizgisinde sıfır uzunlukta bir çizgiyle başlar; kutu hesabında atlanmalı.
- CMEX fontunda `g.unicode` güvenilmez (`∫` → `Z`). `g.originalCharCode` + font adı kullan.
- Type3 bitmap harfleri `rawFillPath` işlemiyle gelir. dvips çizgileri `paintSolidColorImageMask` olarak gelir.
- Aynı font bir PDF'te iki farklı kodlamayla bulunabilir; doğru olanı karakter genişlikleri seçtirir.
- Word, madde işaretlerini ve eski denklemlerin Yunan harflerini U+F0xx özel kodlarıyla yazar; `src/symbols/office.ts` bunları çözer.
- TeX ve Symbol fontlarında `phi` = ϕ, `phi1` = φ. Adobe ad listesi bunun tersini söyler.
- `tests/fixtures/math.tex` hem `pdflatex` ile hem de `\pdfgentounicode=0` eklenerek derlenmeli; ikincisi Unicode bilgisi olmayan eski PDF'leri temsil eder. 504 sembol komutluk test dosyaları `tests/fixtures/semboller/uret.py` ile üretilir.
- Hızlı çizilen harfte tarayıcı çok az nokta verir; `perfect-freehand` seyrek noktada köşeleri koparır. Çizgi her zaman önce `densify` ile sıklaştırılır.
- Kelime harf harf kutusuna oturtulursa basılı yazı gibi durur. Kelime tek parça yazılır: başı ve sonu basılı kelimeye uyar, harf aralıkları elin kendisinindir. Matematikte ise her sembol kendi kutusuna oturur.
- `tests/photo.ts` doldurulmuş şablonun telefon fotoğrafını üretir (açı, kıvrım, gölge, ışık rengi, bulanıklık, gürültü, JPEG). Okuma koduna dokunduysan birkaç değişik çekimle dene ve okunan çizgilere gözle bak.
- WhatsApp fotoğrafı 1600 piksele küçültür. Sık kare kod o boyutta okunmaz; bu yüzden temel şablonun kodu yalnızca adını (`T1`) taşır, öbürleri 125 bayta sınırlıdır.
- Tuval özelliklerine (`canvas.width`) döngü içinde sormak `@napi-rs/canvas` ile on kat yavaşlatır; değeri önce değişkene al.
- Type3 fontta karakter genişliği harf aralığını da içermeli, yoksa kopyalanan metinde kelimeler bölünür.
- Grafik ekseni elle çizilirse basılı kalan ok ucundan ve eğriden kopar; `read.ts` içindeki `withoutFigures` bu çizgileri ayırır.
- Kelime boşluğu harflerin mürekkebinden değil, yer payından (`advance`) ölçülür; `r`, `f`, `1` gibi harflerde mürekkep boşluğu yanıltır ve kelimeler yapışır ya da bölünür.
- Dört çizgiden oluşan ispat sonu kutusu harf değildir, sembol sayımı onu görmez; `rows.ts` içindeki `squaresOf` ayrıca izler.
- pdf.js tuvali saydamlıksız açar. Zemini saydam çizmek için `getContext('2d')` önce bizim tarafımızdan çağrılmalı (`renderPart`), yoksa şekillerin arkası siyah kalır.
- `tests/fixtures/iki-sutun.tex` paragrafları SIRA01, SIRA02 … ile başlar; okuma sırası testi bunları sayar.
- Unicode `ϕ` ile `φ`, `ϵ` ile `ε` harfini aynı sayar (NFKD). Biz saymıyoruz; `alphabet.ts` içindeki `plainForm` buna dikkat eder.

## Değişmez kural

Hiçbir sembol sessizce kaybolmaz. Tanınmayan sembol kullanıcıya gösterilir.
