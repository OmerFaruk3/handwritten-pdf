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
- A5 bitti: taranmış PDF okuma (sayfadaki yazı, formül, tablo, şekil), şüpheli yerleri işaretleme, kelime ve formül düzeltme ekranı. Formüllü sayfalar yalnızca üretilmiş taramalarla denendi. Kullanıcı gerçek bir tarama gönderirse önce onunla dene.
- A6 bitti: ilk açılış hızı, Firefox'ta metin kopyalama, Firefox ve WebKit denemesi, açılış örneği, altbilgi, yayın görevi. Altbilgideki kaynak kod bağlantısını kaldırma: Texo'nun AGPL lisansı ister.
- A7 bitti: yeni arayüz. Ayarlar ile sayfa yan yana, telefonda alt sekmeler, yeni açılış ekranı (`PLAN.md` bölüm 8).
- A8 bitti: sayfa seçme, sayfada kelime ve formül düzeltme, birden fazla yazı, taranmış kâğıt görünümü ve resim indirme (`PLAN.md` bölüm 9).
- A9 bitti: doğal yazı. Serbest satırlar, yorulma, mürekkep farkı, karalama (`PLAN.md` bölüm 10). A10: karalamalar sayfalara eşit dağılıyor (`strike.ts`, `spreadOut`).
- Site yayında: https://omerfaruk3.github.io/handwritten-pdf/ (bakmak için ağ izni `omerfaruk3.github.io` ister). Planlanan aşamalar bitti; sonrası kullanıcının gördüğü sorunlar ve istekleri.

Her aşamanın sonunda bu bölümü ve `PLAN.md` içindeki durumu güncelle.

## Kod haritası

- `src/pdf/open.ts` PDF açma ve sayfa resmi. `src/pdf/encodings.ts` font kodlama adlarını pdf-lib ile okur (pdf.js bunları vermiyor).
- `src/symbols/` karakter → sembol. `identify.ts` ana giriş. `tex-fonts.json` üretilmiş dosyadır: elle değiştirme, `scripts/tex-fonts.ts` içindeki düzeltme listelerini değiştirip `node scripts/tex-fonts.ts` çalıştır (TeX Live gerekir).
- `src/scene/` `read.ts` sayfadaki işaretleri okur, `merge.ts` parçaları birleştirir, `inventory.ts` sembol listesini çıkarır. Her sembolde kimlik, gerçek mürekkep kutusu, taban çizgisi, boy, renk ve dış hat var.
- `src/hand/` el yazısı. `ink.ts` kalem yolu ve mürekkep, `alphabet.ts` bir sembolün çizimini bulur (sıra: kullanıcının çizimi, içinde kullanıcının parçası olan tarif, hazır set, tarif), `recipes.ts` türetme tarifleri, `write.ts` sahneyi sayfaya yazar, `sway.ts` satırların serbestliği ve yorgunluk (iki düzen de kullanır), `store.ts` cihazda saklama (birden fazla yazı; ilkinin kayıt adları eskidir, değiştirme) ve dosya. `ready.json` üretilmiş dosyadır: `scripts/hazir-yazi.ts`.
- `src/paper/` kâğıt şablonu. `layout.ts` ölçüler ve kare kodun içeriği, `template.ts` yazdırılacak PDF, `load.ts` fotoğrafı açma, `find.ts` sayfayı fotoğrafta bulma, `read.ts` kutuları ve mürekkebi okuma, `trace.ts` mürekkepten kalem yolu. `layout.ts`, `SHEET` ve `wanted` basılmış şablonlarla bağlıdır: değişirse eski kâğıtlar okunamaz (testte sabitlendi).
- `src/notebook/` defter düzeni. `regions.ts` sayfayı şekil, tablo ve sütunlara ayırır, `rows.ts` satır ve kelimeleri, `blocks.ts` paragraf, başlık, madde, denklem bloklarını bulur, `words.ts` satır sonunda bölünen kelimeleri birleştirir, `story.ts` bütün sayfaları tek akışa dizer, `layout.ts` akışı deftere yerleştirir, `paper.ts` kâğıdın ölçüleri ve çizgileri, `strike.ts` karalanacak kelimeyi seçer, `loosen.ts` "PDF ile aynı" düzende satırları hizadan ayırır (`looseOf`; dokunma alanları da `shiftAt` ile aynı kadar kayar). Çıktısı yine bir sahnedir: `writeScene` onu da olduğu gibi yazar.
- `src/edit/` PDF'teki yazıyı düzeltme (taranmış sayfanınki ayrıdır: `FixDialog.tsx`). `rewrite.ts` sayfayı satır ve kelimelere ayırır (`segmentsOf`, `wordsOf`) ve düzeltmeleri uygular (`rewrite`): yalnızca o satırın kelimeleri kayar. `compose.ts` yeni kelimeyi ya da LaTeX'i sembollere çevirir, basılı formülü LaTeX'e döndürür (`latexOf`); MathJax içerir, yalnızca `EditDialog.tsx` yüklemeli. `pages.ts` sayfa seçimini okur. `DocPage.printed` PDF'teki hâl, `scene` düzeltilmiş hâldir; `Doc.all` bütün sayfalar, `Doc.pages` seçilenler.
- `src/pdf/strip.ts` eski yazıyı ve elle çizilecek çizgileri PDF'ten siler, `src/pdf/export.ts` el yazısını Type3 font olarak ekler (`writePdf` aynı düzen, `writeNotebook` defter, `writeImages` sayfa resimlerinden PDF).
- `src/scan/` taranmış sayfa. `read.ts` ana giriş (`readPage`): `clean.ts` yönü, eğikliği ve zemini düzeltir, `lines.ts` mürekkebi satır, formül, çizgi ve şekle ayırır, `infer.ts` modellere sorar (`Reader` arayüzü), sonuç `Piece` listesidir (kelime ya da formül; kullanıcı bunları düzeltir). `tex.ts` LaTeX'i MathJax ile dizip sembol ve kutulara çevirir, `scene.ts` parçaları sahneye yerleştirir ve şüpheye karar verir, `background.ts` taranmış sayfanın yerine geçen beyaz sayfayı yapar. `scanner.ts` + `worker.ts` tarayıcıdaki işçi takımı, `store.ts` modelleri ve okunan sayfaları saklar, `models.ts` adres ve özetler, `LICENSE-models.txt` lisanslar.
- Kod üç parça hâlinde iner: `src/App.tsx` (kabuk: dil, dosya seçme, harfler), `src/ui/Work.tsx` (açık PDF'in çalışma masası: ayarlar, sayfalar, indirme) ve `src/scan/scene.ts` + `FixDialog.tsx` (taranmış sayfa). `App.tsx` ve ondan doğrudan yüklenenler pdf.js, pdf-lib veya MathJax'i içeri almamalı; derleme çıktısında `index-*.js` 500 KB'ı geçerse biri almıştır.
- `src/ui/useScan.ts` okumayı yürütür, `ScanCard.tsx` indirme, ilerleme ve özet kartı, `FixDialog.tsx` düzeltme penceresi.
- Arayüzün parçaları: `Start.tsx` açılış ekranı, `Handwriting.tsx` arayüzdeki el yazısı metin ve alfabe görünümü, `Group.tsx` bir ayar bölümü (bilgisayarda yan panelde, telefonda sekmede), `Pages.tsx` içindeki `Preview` kendi içinde kayan sayfa alanı, `DrawDialog.tsx` harf çizme (geniş ekranda yan panelde, dar ekranda pencere), `Icon.tsx` simgeler, `EditDialog.tsx` sayfada düzeltme, `ReadingField.tsx` iki düzeltme penceresinin ortak alanı, `useEdits.ts` düzeltmeleri saklama ve geri alma, `Writings.tsx` yazılar arasında geçiş, `texture.ts` kâğıt dokusu, `raster.ts` sayfayı resme çevirme, `zip.ts` resimleri tek dosyada toplama. Yan yana düzenin ekran koşulu `style.css`, çizim panelininki `App.tsx` içindedir.
- `src/document.ts` PDF'i açmaktan yazmaya kadar olan akış; hem site hem `scripts/cevir.ts` kullanır.
- `src/ui/`, `src/i18n.ts` arayüz ve metinler (Türkçe, İngilizce). `public/ornek.pdf` sitedeki örnek sayfa; `public/` içindeki svg, png ve webp'ler üretilmiştir: `scripts/gorseller.ts` (el yazısının görünüşü değişirse yeniden çalıştır).

## Çalıştırma

- Kod, deponun içindeki `handwritten-pdf/` klasöründedir (kullanıcı klasörü olduğu gibi yükledi). Komutları orada çalıştır.
- `npm ci`: kurulum. Node 22.13 veya üstü gerekir.
- `npm test`: testler. `npm run build`: tip kontrolü ve derleme.
- `npm run goruntu`: siteyi derleyip Chromium'da kullanır (PDF açar, harf çizer, şablonu indirip doldurulmuş fotoğrafını yükler, PDF indirir, kelime düzeltir, sayfa seçer, resim indirir, ikinci yazı ekler), `.goruntu/` içine bilgisayar ve telefon ekran görüntülerini ve inen PDF'i koyar. Ayar değişince sayfanın, ayar da ekrandayken ve hiç kaymadan değiştiğini de denetler. Görünen bir şey değiştiyse çalıştır ve görüntülere gerçekten bak: taşma, üst üste binme, okunmayan yazı, yanlış işaretlenen sembol.
- `npm run goruntu:tarama`: aynı şeyi taranmış PDF ile yapar (okutma, durdurma, düzeltme, indirme, yeniden açma). Modelleri `.modeller/` klasöründen alır; klasör yoksa `node scripts/cevir.ts tests/fixtures/taranmis.pdf çıktı.pdf` onları Hugging Face'ten indirir (305 MB; ağ izni `huggingface.co` ve `us.aws.cdn.hf.co` ister). `ADRES=file:///…/deneme.html` ile tek dosyalık sürüm denenir.
- `node scripts/tarayicilar.ts firefox|webkit [genişlik] [--tarama]`: siteyi gerçek Firefox'ta ve Safari'nin motorunda kullanır (önce `npm run build`). WebKit: `apt-get install webkit2gtk-driver xvfb`, sonra `WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 xvfb-run -a node …`. Firefox: conda-forge'dan `firefox` ve `geckodriver` (micromamba ile), `PATH`'e eklenir.
- `node scripts/tarama-testi.ts`: tarama testlerinin verisini yeniler (`taranmis.pdf` ve modellerin kaydedilmiş yanıtları). Testler modelleri indirmez. Okuma kodu modellere başka şeritler sormaya başlarsa test bunu söyler, o zaman çalıştır.
- `node scripts/incele.ts dosya.pdf [sayfa sayısı]`: bir PDF'in sembol dökümü; kayıp, tanınmayan ve birleşmemiş sembolleri yazar. Sembol koduna dokunduysan birkaç arXiv makalesinde çalıştır.
- `node scripts/cevir.ts girdi.pdf çıktı.pdf [harflerim.json] [--defter cizgili|kareli|duz] [--boy 8] [--ayar free=1,strikes=1,tired=0]`: PDF'i (taranmışsa önce okuyup) el yazısına çevirir, şüpheli okunan yerleri yazar, çıktıyı geri okuyup eksik sembol sayar. El yazısı, silme, yazma veya defter koduna dokunduysan çalıştır ve çıktıya gözle bak (`pdftoppm`).

## Teslim

Claude bu depoya yazamıyor: kullanıcının Claude kuruluşunda GitHub bağlantısı kapalı. Depo herkese açık olduğu için okunabiliyor. Aşama sonunda:

1. İçinde tek bir `handwritten-pdf/` klasörü olan temiz bir zip hazırla (`node_modules`, `dist`, `public/pdfjs`, `.goruntu` olmadan).
2. GitHub'daki son sürümün üzerine açıp `npm ci && npm test && npm run build` ile dene. Kullanıcının yüklemesi tam olarak bunu yapar.
3. Zip'i `handwritten-pdf-A11.zip` gibi adla kullanıcıya gönder. Kullanıcı zip'i **açmadan** https://github.com/OmerFaruk3/handwritten-pdf/upload/main sayfasına bırakır. Depodaki `.github/workflows/zip-ac.yml` görevi zip'i açar, kökteki eski dosyaları siler, `handwritten-pdf/` klasörünü yeniler. Görevin kopyası: `docs/zip-ac.yml`.
4. Yüklemeden sonra `yayin.yml` görevi siteyi kendiliğinden yeniler (kopyası: `docs/yayin.yml`). Zip'i açan görevin değişikliği başka görev başlatmaz, bu yüzden yayın görevi onun bitişini dinler.
5. Yayından önce denetmek gerekirse: `node scripts/tek-dosya.ts el-yazisi-deneme.html`. Çift tıklayınca açılan tek dosyadır.

A2 ve A3 yüklemelerinde klasör sürüklenince dosyalar deponun köküne düz olarak yığıldı, `handwritten-pdf/` klasörü A1'de kaldı. Bu yüzden A4'ten beri zip yükleniyor. Yeni aşamaya başlarken önce depodaki hâle bak: `handwritten-pdf/` son aşamadaysa görev çalışmıştır. Çalışmamışsa kullanıcıya görevi ekletip eklemediğini sor; en güncel kod depodaki en yeni zip'in içindedir.

`.github/workflows` içindeki dosyaları görev değiştiremez; onlar GitHub'ın "yeni dosya" sayfasından eklenir (`zip-ac.yml`, `yayin.yml`).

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
- Tarifte tek yönde aynalama yana yatık yazanın işaretini ters yöne yatırır; simetrik işaret yarım tur döndürülür (`recipes.ts` başındaki not). Yatık parantez basılı dar kutuya sıkışınca da düz çizgiye döner; `write.ts` içindeki `upright` ve `shape` bunu önler. Yerleştirmeye dokunduysan yana yatık bir alfabeyle de bak.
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
- Firefox kopyalanan metni harflerin konumundan kurar ve her harfi kendi eğimine göre ölçer: harf sayfaya döndürülerek yerleştirilirse kelimeler parçalanır. Eğim `write.ts` içinde harf çeşidine işlenir, sayfada yalnızca kaydırma ve daraltma vardır. Yazı boyu da 1 olmamalı (`export.ts` içindeki `SIZE`).
- MathJax varsayılan fontunu da beraberinde getirir; `vite.config.ts` içindeki `alias` onu çıkarır.
- MathJax 4 satır içi formülü `+`, `=` işaretlerinden ayrı SVG'lere böler; `linebreaks: { inline: false }` olmazsa formülün kalanı kaybolur.
- MathJax `\mathcal` harflerini düz harf koduyla yazar; `tex.ts` onları çizim yolundan tanır.
- onnxruntime-web aynı anda iki `run` çağrısını kaldırmaz; `createRun` onları sıraya koyar. Node'da çok iş parçacığı için paketin Node sürümü kullanılır.
- Chrome, diskten açılan sayfada `type: 'module'` işçi çalıştırmaz. `tek-dosya.ts` tarama işçisini klasik işçiye çevirir; işçi kodunda `import.meta.url` kalmamalı.
- Eğim ararken noktalar tam sayı konumda bırakılırsa 0° kayırılır ve küçük eğiklik görülmez.
- Satır okuyan model, kenara dayanmış kısa yazının içini atlar (`(1.1)` → `()`) ve bitişik dipnot numarasını görmez; bu yüzden kenar boşluğu eklenir ve atlanan mürekkep ayrıca okutulur. Kural: okunan harf sayısına değil, sahipsiz kalan mürekkebe bak.
- Satır ve formül görüntüsü tarama işçisine devredilir (`transfer`): sorduktan sonra aynı görüntüye dokunan kod Node'da çalışır, sitede çöker. `tests/replay.ts` bunu taklit eder.
- Formül bulan model, içinde formül olan tabloyu bütünüyle formül sanabilir; `chooseFormulas` tabloyu korur.
- Taranmış sayfada aynı formülün sembolleri `unit` numarası taşır; defter düzeni formülü buna göre bir arada tutar.
- Unicode `ϕ` ile `φ`, `ϵ` ile `ε` harfini aynı sayar (NFKD). Biz saymıyoruz; `alphabet.ts` içindeki `plainForm` buna dikkat eder.
- Safari'nin motorunda `mix-blend-mode`, döndürülmüş sayfanın yazısını kapatıyor. Kâğıt dokusu bu yüzden karışım değil, yarı saydam bir katmandır.
- Bitişik basılmış `ﬁ`, `ﬂ` ayrı harflere bölünür; harflerin `outline`'ı boştur, basılı biçim ilk harfin `tied` alanındadır. Basılı yazı gösteren kod `printPath` kullanmalı, yoksa o harfler görünmez.
- Rastgelelik her kelimede, kelimenin yerinden yeniden tohumlanır (`write.ts`, `reseed`): bir kelime değişince sayfanın kalanı aynı kalır. Kayan satırda tohum harfin asıl yerinden (`home`) gelir, yoksa kaydırıcı oynarken bütün harfler biçim değiştirir.
- Sahnede `struck` harf ve `scribble` çizgi PDF'te yoktur (karalama). Sembol sayan, eksik arayan kod bunları atlamalı; PDF'e yazı değil şekil olarak girerler.
- Seyrek görünen bir özellik her kelimede ayrı zar atarak dağıtılmaz: kimi sayfada hiç görünmez, kullanıcı bozuk sanır. Adaylar gruplara bölünür, her gruptan biri seçilir.
- "PDF ile aynı" düzende kelime boşluğu 0,29 em'den dar bırakılırsa el yazısında kelimeler yapışır; dolu satırda kayma bu yüzden sınırlıdır.
- `wordsOf` ve `segmentsOf` sonucu sahne nesnesine bağlı saklar; düzeltilmiş sahneyi `{ ...scene }` ile kopyalayan kelime bilgisini yitirir.
- Ekran görüntüsüne bakan denemede yeni düğmeler eski seçiciye takılabilir: iki sayfalı `taranmis.pdf`'in ikinci sayfası taranmış değildir, onda da `.pieces button` vardır.
- Sayfalar `.preview` içinde kayar, pencere kaymaz. Görünürlüğe bakan kod (`IntersectionObserver`) kökünü `.preview` almalı; tuvaller `ShownWidth` değişince yeniden çizilir, yoksa yakınlaştırınca bulanık kalır.

## Değişmez kural

Hiçbir sembol sessizce kaybolmaz. Tanınmayan sembol kullanıcıya gösterilir.
