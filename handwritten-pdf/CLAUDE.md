# El yazısı projesi: yeni sohbetler buradan başlar

Kullanıcı Türkçe konuşuyor. Ona Türkçe ve teknik olmayan bir dille yaz.

## Önce oku

`PLAN.md`: hedef, kararlar, mimari, aşamalar. Kararlar tablosundaki "Kullanıcı" satırlarını kullanıcıya sormadan değiştirme.

## Şu anki durum

- A0 bitti: site PDF açıyor, sayfaları gösteriyor.
- A1 bitti: PDF'teki her karakter sembole çevriliyor, parçalı semboller birleşiyor, sitede sembol listesi ve sayfa üzerinde işaretleme var. Formül modelleri denendi, sonuç `PLAN.md` bölüm 6'da.
- Sırada A2: ekranda harf çizme, alfabe, rastgeleleştirme, aynı düzende PDF çıktısı.

Her aşamanın sonunda bu bölümü ve `PLAN.md` içindeki durumu güncelle.

## Kod haritası

- `src/pdf/open.ts` PDF açma ve sayfa resmi. `src/pdf/encodings.ts` font kodlama adlarını pdf-lib ile okur (pdf.js bunları vermiyor).
- `src/symbols/` karakter → sembol. `identify.ts` ana giriş. `tex-fonts.json` üretilmiş dosyadır: elle değiştirme, `scripts/tex-fonts.ts` içindeki düzeltme listelerini değiştirip `node scripts/tex-fonts.ts` çalıştır (TeX Live gerekir).
- `src/scene/` `read.ts` sayfadaki işaretleri okur, `merge.ts` parçaları birleştirir, `inventory.ts` sembol listesini çıkarır. A2 bu sahneden çizecek: her sembolde kimlik, gerçek mürekkep kutusu, boy, renk ve dış hat var.
- `src/App.tsx`, `src/i18n.ts` arayüz ve metinler (Türkçe, İngilizce).

## Çalıştırma

- Kod, deponun içindeki `handwritten-pdf/` klasöründedir (kullanıcı klasörü olduğu gibi yükledi). Komutları orada çalıştır.
- `npm ci`: kurulum. Node 22.13 veya üstü gerekir.
- `npm test`: testler. `npm run build`: tip kontrolü ve derleme.
- `npm run goruntu`: siteyi derleyip Chromium'da açar, `.goruntu/` içine bilgisayar ve telefon ekran görüntüleri koyar. Görünen bir şey değiştiyse çalıştır ve görüntülere gerçekten bak: taşma, üst üste binme, okunmayan yazı, yanlış işaretlenen sembol.
- `node scripts/incele.ts dosya.pdf [sayfa sayısı]`: bir PDF'in sembol dökümü; kayıp, tanınmayan ve birleşmemiş sembolleri yazar. Sembol koduna dokunduysan birkaç arXiv makalesinde çalıştır.

## Teslim

Claude bu depoya yazamıyor: kullanıcının Claude kuruluşunda GitHub bağlantısı kapalı. Depo herkese açık olduğu için okunabiliyor. Aşama sonunda:

1. İçinde tek bir `handwritten-pdf/` klasörü olan temiz bir zip hazırla (`node_modules`, `dist`, `public/pdfjs`, `.goruntu` olmadan).
2. GitHub'daki son sürümün üzerine açıp `npm ci && npm test && npm run build` ile dene. Kullanıcının yüklemesi tam olarak bunu yapar.
3. Kullanıcıya gönder. Kullanıcı zip'i açar, içindeki `handwritten-pdf` klasörünü https://github.com/OmerFaruk3/handwritten-pdf/upload/main sayfasına sürükler.

Yükleme dosya silmez; silinmesi gereken dosya varsa kullanıcıya adıyla söyle. Noktayla başlayan dosyalar (`.gitignore`, `.github`, `.claude`) bu yolla GitHub'a ulaşmadı; önemli bilgiyi onlara koyma. Otomatik test ve yayın dosyası (`.github/workflows`) A6'da GitHub'ın kendi "yeni dosya" sayfasından eklenecek.

## Denemelerden öğrenilenler

- pdf.js'te font adı (`font.name`) yalnızca `fontExtraProperties: true` ile gelir.
- Karakterin çizim yolu için `disableFontFace: true` gerekir; yol `commonObjs` içinde `<fontId>_path_<fontChar>` anahtarındadır. Her yol taban çizgisinde sıfır uzunlukta bir çizgiyle başlar; kutu hesabında atlanmalı.
- CMEX fontunda `g.unicode` güvenilmez (`∫` → `Z`). `g.originalCharCode` + font adı kullan.
- Type3 bitmap harfleri `rawFillPath` işlemiyle gelir. dvips çizgileri `paintSolidColorImageMask` olarak gelir.
- Aynı font bir PDF'te iki farklı kodlamayla bulunabilir; doğru olanı karakter genişlikleri seçtirir.
- TeX ve Symbol fontlarında `phi` = ϕ, `phi1` = φ. Adobe ad listesi bunun tersini söyler.
- `tests/fixtures/math.tex` hem `pdflatex` ile hem de `\pdfgentounicode=0` eklenerek derlenmeli; ikincisi Unicode bilgisi olmayan eski PDF'leri temsil eder. 504 sembol komutluk test dosyaları `tests/fixtures/semboller/uret.py` ile üretilir.

## Değişmez kural

Hiçbir sembol sessizce kaybolmaz. Tanınmayan sembol kullanıcıya gösterilir.
