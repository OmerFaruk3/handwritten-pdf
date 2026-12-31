# El yazısı projesi: yeni sohbetler buradan başlar

Kullanıcı Türkçe konuşuyor. Ona Türkçe ve teknik olmayan bir dille yaz.

## Önce oku

`PLAN.md`: hedef, kararlar, mimari, aşamalar. Kararlar tablosundaki "Kullanıcı" satırlarını kullanıcıya sormadan değiştirme.

## Şu anki durum

- A0 bitti: site PDF açıyor, sayfaları gösteriyor, karakterleri font adı ve koduyla okuyor (`src/pdf/glyphs.ts`).
- Sırada A1: karakteri sembole çeviren tablo, parça birleştirme, formül modeli denemesi.

Her aşamanın sonunda bu bölümü ve `PLAN.md` içindeki durumu güncelle.

## Çalıştırma

- `npm ci`: kurulum. Node 22.13 veya üstü gerekir.
- `npm test`: testler. `npm run build`: tip kontrolü ve derleme.
- `gorsel-kontrol` skill'i: siteyi tarayıcıda açıp ekran görüntüsü alır. Görünen bir şey değiştiyse mutlaka çalıştır.

## Teslim

Claude bu depoya yazamıyor: kullanıcının Claude kuruluşunda GitHub bağlantısı kapalı. Depo herkese açık olduğu için okunabiliyor. Aşama sonunda `git archive` benzeri temiz bir zip hazırla (`node_modules`, `dist`, `public/pdfjs` olmadan), boş bir klasörde `npm ci && npm test && npm run build` ile dene ve kullanıcıya gönder. Kullanıcı https://github.com/OmerFaruk3/handwritten-pdf/upload/main sayfasına yükler. GitHub'a yükleme dosya silmez; silinmesi gereken dosya varsa kullanıcıya adıyla söyle.

## Denemelerden öğrenilenler

- pdf.js'te font adı (`font.name`) yalnızca `fontExtraProperties: true` ile gelir.
- Karakterin çizim yolu için `disableFontFace: true` gerekir; yol `commonObjs` içinde `<fontId>_path_<fontChar>` anahtarındadır.
- CMEX fontunda `g.unicode` güvenilmez (`∫` → `Z`). `g.originalCharCode` + font adı kullan.
- TeX font tabloları, TeX Live'daki `.pfb` dosyalarının `dup <kod> /<ad> put` satırlarından üretilebilir. CMEX adlarının çoğu standart Unicode tablosunda yok, eşlemeyi elle tamamlamak gerekir.
- `tests/fixtures/math.tex` hem `pdflatex` ile hem de `\pdfgentounicode=0` eklenerek derlenmeli; ikincisi Unicode bilgisi olmayan eski PDF'leri temsil eder.

## Değişmez kural

Hiçbir sembol sessizce kaybolmaz. Tanınmayan sembol kullanıcıya gösterilir.
