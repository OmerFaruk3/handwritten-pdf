# PDF'i kendi el yazına çeviren site: plan

Son güncelleme: 1 Ocak 2027. Durum: A0-A9 bitti. Site yayında: https://omerfaruk3.github.io/handwritten-pdf/

## Hedef

Herkesin kendi el yazısını bir kez tanıtıp herhangi bir PDF'i o yazıya çevirebildiği bir web sitesi. Örnek alınan sitelerden farkı, denklemlerin de eksiksiz ve kullanıcının kendi eliyle yazılmış görünmesi.

## Alınan kararlar

| Konu | Karar | Kaynak |
|---|---|---|
| Öncelikli PDF'ler | LaTeX not ve makaleleri, taranmış PDF'ler | Kullanıcı |
| Harf girişi | Ekranda çizim ve kâğıt şablonu, ikisi de ilk sürümde | Kullanıcı |
| Sayfa düzeni | PDF ile aynı düzen ve defter kâğıdı, ikisi de ilk sürümde | Kullanıcı |
| Kodun yeri | https://github.com/OmerFaruk3/handwritten-pdf (herkese açık) | Kullanıcı |
| Koda ekleme | Claude depoyu okuyabiliyor, yazamıyor (izin kuruluş yöneticisinde). Aşama sonunda zip verilir, kullanıcı GitHub'a yükler, zip'i orada bir GitHub görevi açar | Zorunluluk |
| Uygulama mı, site mi | Web sitesi. Kurulum istemez; telefon, tablet ve bilgisayarda aynı çalışır | Kullanıcı eğilimi + öneri |
| Sunucu | Yok. PDF ve el yazısı cihazdan çıkmaz, barındırma ücretsiz olabilir | Varsayım |
| Formül modeli | Texo (AGPL-3.0). Kullanıcı: "hangisi daha sağlıklı çalışıyorsa o"; daha doğru olan seçildi. Karşılığında depo herkese açık kalmalı ve yayındaki site depoya bağlantı vermeli | Kullanıcı |
| Hesap | Yok. Alfabe cihazda saklanır, dosya olarak dışa ve içe aktarılır | Varsayım |
| Arayüz dili | Türkçe ve İngilizce | Varsayım |

"Varsayım" satırları kullanıcı aksini söylerse değişir.

## Örnek sitede ölçülen sorunlar

ihatepdf.cv, `tests/fixtures/math.tex` dosyasından üretilen bir sayfayla denendi. Karşılaştırma: `docs/karsilastirma.png`.

1. **Çizdirdiği set 86 karakter.** Yunan harfleri, `∫ ∑ √ ∂ ∞ ≤ ∈`, `< > { }` ve `ğ ü ş ı ö ç` yok. Bunlar ince, basılı biçimde kalıyor ve el yazısının yanında sırıtıyor.
2. **Sembol sessizce kayboluyor.** Denklem (2)'de soldaki büyük parantez çıktıda yok. pdf.js bu karakteri boşluk olarak okuyor.
3. **Uzayan parantezler kopuyor.** Matris parantezleri üst, orta ve alt parçalardan oluşur; parçalar ayrı ayrı işlenince ortası boş kalıyor.
4. **Alt simgeler bozuluyor.** `a₁₁` satırla aynı boyda `a11` oluyor, aynı matristeki `aₘₙ` ise doğru kalıyor.
5. **Farklı semboller aynılaşıyor.** `ℝ` ile `R`, `𝒜` ile `A`, `ϵ` ile `ε`, `ϕ` ile `φ` aynı görünüyor.

Kök neden: pdf.js, LaTeX'in büyük sembol fontunu (CMEX) yanlış okuyor: `∫`→`Z`, `∑`→`X`, `√`→`q`, `(`→boşluk. Font adı ve karakter kodu ise doğru geliyor. Bu ikisiyle test sayfasındaki 371 karakterin 371'i tanındı; Unicode bilgisi silinmiş PDF'te de sonuç aynı.

## Mimari

Her giriş türü aynı ara biçime çevrilir, her çıktı bu ara biçimden çizilir.

```
LaTeX/Word PDF ─► sembol çıkarma ──────────┐
Taranmış PDF ──► düzen + OCR ─► LaTeX ─────┼─► SAHNE ─► düzen ─► el yazısı ─► PDF
                                           │   (semboller, kutular,
Ekranda çizim ─┐                           │    çizgiler, resimler)
Kâğıt şablonu ─┴─► ALFABE ─────────────────┘
```

**Sahne**, sayfadaki her sembol için kimlik, gerçek mürekkep kutusu, renk ve rol (düz metin, üs, alt simge, ayraç, kök) tutar. Kutu fontun kendi çizim yolundan hesaplanır; test sayfasındaki 218 farklı karakterin hepsinde yol alınabildi.

### 1. Sembol tanıma

Her karakter için sırayla denenir:

1. TeX font adı + karakter kodu tablosu (130 font ailesi). PDF'teki karakter genişlikleri fontun bilinen genişlikleriyle karşılaştırılarak doğrulanır. TeX fontlarında PDF'in Unicode bilgisinden önce gelir, çünkü o bilgi yanlış okunabiliyor.
2. Karakterin font içindeki adı.
3. PDF'in Unicode bilgisi.
4. Adı olmayan eski bitmap fontlarda (Type3) genişlik dizisi: hangi TeX fontuna uyduğu buradan bulunur.
5. Hiçbiri tutmazsa şekil, kullanıcının kalem kalınlığıyla çizilir ve "tanınmayanlar" listesinde gösterilir.

A1 ölçümü: 504 LaTeX sembol komutu, 12 arXiv makalesi (yaklaşık 654 bin karakter). Kayıp sembol 0, birleşmemiş parça 0. Tanınmayan yalnızca iki makaledeki birkaç özel simge; bunlar listeleniyor.

A2 ölçümü: aynı 12 makale el yazısına çevrildi, çıkan PDF'ler geri okundu. 651.355 sembolden eksik 0; tanınmayan 14 simge basılı biçimiyle kaldı.

**Değişmez kural: hiçbir sembol sessizce kaybolmaz.** Giren karakter sayısı ile çıkan karakter sayısı her dönüşümde karşılaştırılır.

### 2. Parçaları birleştirme

- `/` + `∈` → `∉`, `∼` + `=` → `≅`, `|` + `→` → `↦`
- Uzayan parantez, köşeli parantez ve süslü parantez parçaları → tek ve kesintisiz bir çizim
- Kök işareti + üst çizgi → tek kalem hareketi
- Kesir çizgisi, üst çizgi, tablo çizgisi → hafif titrek el çizgisi
- `ﬁ`, `ﬂ`, `ﬃ` → ayrı harfler

### 3. Alfabe

Bütün sembolleri üçer kez çizdirmek kullanıcıyı yorar. Yük üç yolla azaltılır:

- **Türetme:** `≤`, `<` ile çizgiden; `ğ`, `g` ile işaretten; `ℝ`, `R` ile ek çizgiden; büyük parantez, küçüğünden üretilir. Kullanıcı isterse üzerine kendi çizimini koyar.
- **PDF'e göre sorma:** PDF yüklenince "bu dosyada çizmediğin 9 sembol var" denir ve yalnızca onlar, sık geçenden başlayarak istenir.
- **Hazır set:** Çizilmeyen semboller, kullanıcının kalem kalınlığıyla yazılan hazır el çizimleriyle tamamlanır. Eğime uydurma henüz yok.

Harfler için 3, semboller için 1 örnek istenir.

**Kâğıt şablonu (A3'te yapıldı).** Temel şablon 136 sembol, 2 sayfa. PDF açıksa yalnızca o PDF'in eksik sembolleri için şablon da üretilir. Okuma adımları:

1. Dört köşe işareti sayfanın duruşunu verir. Kare kod sayfanın içeriğini ve yönünü taşır, bu yüzden şablon başka cihazda da okunur.
2. Her kutunun basılı çizgileri ayrıca aranır, çünkü kıvrılan kâğıtta kutular birkaç milimetre kayar. Bütün kutulardan kâğıdın kıvrımı hesaplanır, aykırı bulunan kutu buna göre düzeltilir.
3. Kutudaki mürekkep, kalemin geçtiği yola çevrilir. Böylece kâğıttan gelen harf ekranda çizilenle aynı türdendir: tarifler, kalem kalınlığı ve rastgeleleştirme ikisinde de aynı çalışır.
4. Kullanıcı okunan harfleri görür, kötü çıkanı çıkarır, sonra kaydeder. Kutudan taşanlar işaretlenir.

A3 ölçümü, bilgisayarda üretilmiş telefon fotoğraflarıyla yapıldı: 12 çekim koşulu (yan, ters, eğik, kıvrık, bulanık, karanlık, küçük, uzak, kurşun kalem, kırmızı ve kalın kalem, düz tarama) ve gerçek insanların kalemle yazdığı 125 örnek. Her koşulda bütün kutular doğru sembole ayrıldı, boş kutulardan harf çıkmadı. Okunan çizgi gerçeğinden ortanca 0,2-0,5 mm sapıyor. Çok bulanık fotoğrafta `?` gibi harflerin noktası düşebiliyor. **Gerçek bir kâğıt ve telefon fotoğrafı henüz denenmedi.**

### 4. Doğal görünüm

- Aynı harfin farklı örnekleri arasında geçiş; aynı örnek art arda gelmez.
- Her harfte yumuşak ve küçük şekil bozulması. Titreme değil, yavaş değişen bir sapma.
- Satır boyunca hafif dalgalanma, kelime aralığında ve mürekkep kalınlığında değişim.
- Denklemlerde sınır daha dar: üs ile alt simge birbirine girmez, `=` ile `−` okunur kalır.
- "Dağınıklık" ayarı ve sabit bir başlangıç sayısı: önizleme ile indirilen dosya aynı olur, "yeniden yaz" düğmesi yeni bir çeşitleme üretir.

### 5. Sayfa düzeni

- **PDF ile aynı (A2'de yapıldı):** Sembol kendi kutusuna oturtulur. Harf genişliği farkı kelime içinde dağıtılır. Resimler, grafikler, bağlantılar ve renkli yazılar korunur, eski metin dosyada kalmaz. Kesir ve tablo çizgileri elle çizilir; grafiklerin eksenleri ve eğrileri olduğu gibi kalır, içlerindeki yazılar el yazısına döner. Yeni yazı fonta gömülür: aranabilir, kopyalanabilir, büyütünce bozulmaz.
- **Defter (A4'te yapıldı):** Paragraflar çizgili, kareli veya düz kâğıda yeniden akar. Satır içi formül bölünmez kutu, ayrı satırdaki denklem tek parça olarak taşınır. Tablo ve şekiller olduğu gibi yerleştirilir.

Defterin adımları:

1. Sayfa şekil, tablo ve sütunlara ayrılır. Önce sol sütun, sonra sağ sütun okunur; sütunları aşan başlık ve şekiller sayfayı şeritlere böler.
2. Satırlar paragraf, başlık, madde, dipnot, açıklama ve denklem olarak ayrılır. Sütun veya sayfa sonunda bölünen paragraf birleşir, satır sonu tiresi kalkar, `well-known` gibi kelimenin kendi tiresi kalır.
3. Yazı satır çizgilerine oturur. Kelimeye ayrılan yer, kullanıcının elinin ne kadar geniş yazdığına göre ayarlanır.
4. Sayfa numarası ve her sayfada yinelenen başlık baştan çıkarılmıştır. Kullanıcı listeden geri alabilir, herhangi bir bölümü çıkarabilir veya yerini değiştirebilir.

A4 ölçümü: aynı 12 makale (263 sayfa, 651.355 sembol) deftere çevrildi, çıkan PDF'ler geri okundu. Kaybolan sembol 0. 6, 8 ve 11 mm satır aralığında sayfadan taşan yazı yok. 38 sayfalık makale tarayıcıda yaklaşık 1 saniyede diziliyor, 3 saniyede iniyor. Okuma sırası makalelerden seçilen sayfalarda gözle, iki sütunlu deneme belgesinde otomatik testle denetlendi.

Bilinen küçük kusurlar: belgede başka yerde geçmeyen tireli kelime satır sonuna denk gelirse tiresini kaybedebilir (`sequence-aligned`); yan yana iki şeklin açıklaması tek paragrafta birleşebilir; eski bitmap fontlarda kalın yazı ayırt edilmez.

İndirilen PDF'ten metin kopyalama ve arama Chrome'da da Firefox'ta da çalışır (Firefox A6'da düzeldi). 12 makalenin 11'inde, asıl PDF'ten kopyalanan dört harf ve üstü kelimelerin en az %96'sı el yazılı PDF'ten de bütün kopyalanıyor, çoğunda %99'dan fazlası. Kalan makale (0704.0001) %65: asıl PDF'in kendi metni bozuk (`ulation`, `ross`), el yazılısı o kelimeleri doğru yazıyor.

### 6. Taranmış PDF

A5'te yapıldı. Sayfa resimden okunup Sahne'ye çevrilir; oradan sonrası LaTeX PDF'leriyle aynıdır (aynı düzen, defter, PDF).

1. **Temizleme.** Yan veya ters duran sayfa çevrilir, eğiklik ve kâğıt kıvrımı düzeltilir, zemin beyazlatılır.
2. **Ayırma.** Bir model bölgeleri (paragraf, başlık, tablo, şekil, dipnot), bir model formüllerin yerini bulur. Bunlar yalnızca ipucudur: satırlar, tablo çizgileri ve formül sınırları mürekkebin kendisinden çıkar. Böylece hiçbir mürekkep açıkta kalmaz; hiçbir şeye ait olmayan parça "okunamadı" diye listeye girer.
3. **Okuma.** Düz yazıyı PP-OCRv5 Latin, formülleri Texo okur. Atlanan harf varsa kelime tek başına yeniden okunur. Türkçe sayfada `i` ile `ı` ayrımını harfin üstündeki nokta belirler.
4. **Yerleştirme.** Formülün LaTeX'i MathJax ile dizilir ve basılı mürekkebin kutusuna oturtulur. Yazı boyu, taban çizgisi ve kalınlık mürekkepten ölçülür.
5. **Şüphe.** Modelin güveni düşükse, okunan yazı mürekkebin boyuna uymuyorsa ya da iki okuma farklı çıktıysa yer sarıyla işaretlenir. Kullanıcı şüpheli yerlere sırayla bakar veya herhangi bir kelimeye, formüle dokunur: düzeltir, taranmış hâliyle bırakır ya da siler. Yazılacak hâli anında görünür.

Okuma araçları 305 MB'dır, ilk taranmış PDF'te kullanıcının onayıyla bir kez iner ve tarayıcıda saklanır. Okunan sayfalar ve düzeltmeler de saklanır (son 5 belge). Okuma ayrı iş parçacıklarında yapılır, ekran donmaz.

**A5 ölçümü.** 10 sayfa (Türkçe ve İngilizce notlar, 7 makale, sitedeki örnek), her biri üç bozulmayla; bozulmalar bilgisayarda üretildi. Okunan sayfa, aynı sayfanın asıl PDF'indeki sembollerle karşılaştırıldı.

| Bozulma | Doğru sembol | Baştan sona doğru formül | Yanlış sembol | Yanlışların sarıyla işaretlenen kısmı |
| --- | --- | --- | --- | --- |
| Temiz tarama | 21990 / 22034 (%99,8) | 1191 / 1201 (%99,2) | 44 | 33 |
| Telefon fotoğrafı benzeri | 21860 / 22034 (%99,2) | 1117 / 1201 (%93,0) | 174 | 132 |
| Kötü fotokopi benzeri | 21064 / 22034 (%95,6) | 811 / 1201 (%67,5) | 970 | 768 |

Yani yanlışların dörtte biri kadarı işaretsiz kalır; bu yüzden ekranda "yanlış görürsen dokun" da yazar.

Gerçek tarama olarak yalnızca OCRmyPDF projesinin deneme belgesi (tek sayfalık, formülsüz İngilizce broşür; düz, eğik ve dört yöne çevrilmiş hâlleri) denendi: yaklaşık 3740 sembol, sayfa başına 1-3 şüpheli yer. Bu belge iki hatayı ortaya çıkardı, ikisi de düzeldi: sıkışık satırda kelimelerin bitişmesi ve sitede ters duran sayfada okumanın yarıda kalması.

**Model denemesi (A1).** 40 bilinen formül ve 5 makaleden kesilmiş 37 denklem; temiz hâlleri ve bilgisayarda bozulmuş "taranmış" hâlleri (eğiklik, bulanıklık, gri zemin, gürültü, JPEG). Model çıktısı derlenip sembolleri doğru cevapla sayıldı. Hücreler: sembol doğruluğu (kusursuz denklem).

| | Texo | PP-FormulaNet_plus-S |
|---|---|---|
| 40 formül, temiz | %100 (40/40) | %97,5 (34/40) |
| 40 formül, taranmış | %100 (40/40) | %91,1 (13/40); zemin temizlenince %95,1 (29/40) |
| Makale, temiz | %99,9 (36/37) | %98,8 (33/37) |
| Makale, taranmış | %99,7 (34/37) | %97,1 (21/37); zemin temizlenince %99,0 (31/37) |
| İndirme | 80 MB | 231 MB; 8 bite küçültülünce 103 MB, doğruluk aynı kaldı |
| Tarayıcıda, tek çekirdek | denklem başına 1 sn'den az | denklem başına 1 sn'den az |
| Lisans | AGPL-3.0 | Apache-2.0 |

- TexTeller elendi: 317 MB ve denklem başına 3 sn (bu denemede önbelleksiz çalıştırıldı).
- PP-FormulaNet sona nokta veya virgül ekliyor, `⌈⌉` ile `⌊⌋` işaretlerini ve küp kökü karıştırıyor. Zemin temizleme ona yarıyor, Texo'ya yaramıyor.
- Ölçümün sınırı: yalnızca doğru sembollerin çıkıp çıkmadığına bakıldı, yerleşimlerine değil. Gerçek telefon fotoğrafı denenmedi.
- İki model de düz yazıda kötü. Metin ile denklem bölgesini doğru ayırmak bu yüzden A5'in asıl işi.
- Deneme dosyaları: `docs/formul-denemesi/`.

Seçim: Texo (bkz. kararlar). Düz yazı için tesseract.js yerine PP-OCRv5 Latin kullanıldı: 8 MB, ve Türkçe deneme taramasında 1547 harfte hatası yoktu (Tesseract'ta 6).

### 7. Yayın

A6'da yapıldı. Site GitHub Pages'te durur: https://omerfaruk3.github.io/handwritten-pdf/. `docs/yayin.yml` görevi her zip yüklemesinden sonra testleri çalıştırıp siteyi yeniler. Kullanıcı gereken iki ayarı yaptı; yeni sürüm için zip yüklemek yeter.

- **İlk açılış.** Açılışta inen kod sıkıştırılmış 1,7 MB'tan 136 KB'a indi. PDF araçları sayfa göründükten sonra arkada, formül dizgisi yalnızca taranmış sayfada iner.
- **Tarayıcılar.** Chromium, Firefox 162 ve Safari'nin motoru olan WebKitGTK 2.52'de çevirme, defter, indirme, şablon ve taranmış sayfa okuma denendi. Gerçek bir iPhone veya Android telefon denenmedi.
- **Safari.** Bir hafta uğranmayan sitenin kayıtlarını silebilir; harfleri olan Safari kullanıcısına dosyaya kaydetmesi söylenir.
- **Aksaklıklar.** İnmeyen parça, kapalı depo, bozuk PDF ve beklenmedik hata için ayrı açıklama çıkar; boş sayfa kalmaz.
- **Lisans.** Altbilgide kaynak koda ve lisanslara bağlantı var.

### 8. Arayüz

A7'de kullanıcının isteğiyle yenilendi: ayar değişince sayfayı görmek için aşağı inip çıkmak gerekmesin.

- **Yan yana.** PDF açılınca ekran ikiye ayrılır: solda ayarlar, sağda kendi içinde kayan sayfalar. Her değişiklik sayfada hemen görünür. Harf çizme de sol panelde açılır; kaydedilen harf sayfada o anda yerini alır. Yan çevrilmiş telefonda da düzen budur.
- **Telefon ve dik tablet.** Sayfa üstte kalır, ayarlar alttaki sekmelerden (Tarama, Harfler, Düzen, Yazı, Çıktı) açılır ve ekranın yarısını geçmez. Harf çizme tam ekrandır, çünkü parmakla çizmek yer ister.
- **Her an elde.** İndirme, başka PDF, asıl PDF ile karşılaştırma, sayfa numarası ve bilgisayarda yakınlaştırma üstte durur.
- **Açılış.** Başlık sitenin kendi motoruyla, varsa kullanıcının harfleriyle yazılır. Basılı ve el yazısı sayfa arasındaki çizgi kaydırılabilir. Kullanıcının alfabesi çizgili kâğıtta görünür.

### 9. Sayfa seçme, sayfada düzeltme, yazılar, kâğıt görünümü

A8'de kullanıcının seçtiği dört özellik.

- **Sayfa seçme.** `1-3, 7` gibi yazılır. Seçilmeyen sayfalar belgede durur, yeniden seçilebilir; yapılan düzeltmeler kaybolmaz.
- **Sayfada düzeltme.** El yazılı sayfada (defterde de) bir kelimeye ya da formüle dokununca pencere açılır: PDF'teki satır, yeni hâlin el yazısıyla önizlemesi, yazı ya da LaTeX alanı. Yan yana kelimeler birlikte seçilebilir. Yalnızca o satırın kelimeleri kayar; sığmazsa satır biraz sıkışır. Basılı formül LaTeX'e çevrilir ve yeniden dizilip karşılaştırılarak doğrulanır: matematik makalelerinde formüllerin %97-100'ü, tablo ve matris ağırlıklı belgelerde yaklaşık %80'i açılır. Çevrilemeyen formül boş alanla açılır, sayfada olduğu gibi durur. Düzeltmeler cihazda dosyanın parmak iziyle saklanır. Yan yazılmış yazı düzeltilemez.
- **Birden fazla yazı.** Her yazının kendi harfleri, kalemi, mürekkebi ve dağınıklığı vardır. Tek yazısı olanın kayıtları eski yerinde durur.
- **Taranmış kâğıt görünümü.** Kâğıt dokusu, hafif gölge ve eğiklik; önizlemede ve inen dosyada aynıdır. Açıkken PDF, sayfa resimlerinden oluşur: yazı seçilemez. "Resim olarak indir" tek sayfada JPEG, çok sayfada zip verir; 200 dpi.

### 10. Doğal yazı

A9'da kullanıcının isteği: satırlar cetvelle hizalanmış gibi durmasın.

- **Serbest satırlar** (0-1 arası kaydırıcı, varsayılan orta). Satır başları ve sonları birkaç milimetre oynar, kenar sayfanın altına doğru yavaşça kayar, satırlar hafif eğilir, kelime araları eşit olmaz. Denklem, şekil ve numara tek parça kayar. "PDF ile aynı" düzende oynama küçüktür: satır, yanındaki sütuna veya şekle olan uzaklığın en çok üçte biri kadar taşar; tablo, şekil ve basılı zemine yapışık yazı yerinden oynamaz.
- **Yorulma** (varsayılan açık). Sayfa sonuna doğru yazı %7-9 büyür ve dağılır, yeni sayfada toparlanır.
- **Mürekkep farkı** (varsayılan açık). Koyuluk yazı boyunca yavaşça değişir; bir renk en çok sekiz tona ayrılır, dosya şişmez.
- **Karalama** (varsayılan kapalı). Kelimeye yanlış başlanır, üstü çizilir, doğrusu ardından eksiksiz yazılır. Yanlış harfler PDF'e yazı değil şekil olarak girer: aramaya ve kopyalanan metne karışmaz. "PDF ile aynı" düzende yalnızca sağında yer olan kısa satırlarda görülür. Karalamalar sayfalara eşit dağıtılır: uygun yeri olan her sayfada bir ile üç arası.

Ayarlar her yazının kendisine aittir. Kaydırıcı oynarken harflerin biçimi değişmez, yalnızca yerleri değişir.

## Araçlar

| İş | Araç | Lisans |
|---|---|---|
| Arayüz | Vite, React, TypeScript | MIT (Vite, React) |
| PDF okuma | pdf.js | Apache-2.0 |
| PDF yazma | @cantoo/pdf-lib (pdf-lib'in kopyalamaya karşı korunmuş PDF'leri de açan sürümü) | MIT |
| Hazır el yazısı | EMS Tech (harfler), Hershey (Yunan, süslü harfler); ayrıntı `src/hand/LICENSE-ready.txt` | OFL 1.1 / serbest |
| Formül yerleşimi | MathJax 4 | Apache-2.0 |
| Kalem çizgisi | perfect-freehand | MIT |
| Şablondaki kare kod | qr | MIT / Apache-2.0 |
| Model çalıştırma | onnxruntime-web | MIT |
| Sayfa bölgeleri | PP-DocLayoutV4 | Apache-2.0 |
| Formüllerin yeri | Pix2Text MFD 1.5 | MIT |
| Düz yazı okuma | PP-OCRv5 Latin | Apache-2.0 |
| Formül okuma | Texo (FormulaNet); ayrıntı `src/scan/LICENSE-models.txt` | AGPL-3.0 |

MuPDF kullanılmadı: denemede CMEX sembollerini tanıyamadı.

## Aşamalar

Her aşama ayrı bir sohbette yapılabilir. Aşama sonunda bu dosya ve `CLAUDE.md` güncellenir.

| # | İçerik | Bitti sayılması için |
|---|---|---|
| A0 ✔ | Proje iskeleti, PDF açma ve önizleme, otomatik testler, görsel kontrol skill'i | Site bir PDF açıp gösteriyor, testler geçiyor |
| A1 ✔ | Sembol çıkarma, parça birleştirme; ayrıca formül modeli denemesi | Test sayfası ve 4 makalede kayıp sembol 0; her karakter ya tanınmış ya da listelenmiş |
| A2 ✔ | Ekranda çizim, alfabe, rastgeleleştirme, aynı düzende çıktı | Kullanıcı kendi yazısıyla bir ders notunu çevirip indirebiliyor |
| A3 ✔ | Kâğıt şablonu ve fotoğraftan okuma | Telefonla çekilmiş dolu şablon doğru harflere ayrılıyor |
| A4 ✔ | Defter düzeni | Denklemler bölünmeden, okuma sırası bozulmadan akıyor |
| A5 ✔ | Taranmış PDF ve formül düzeltme ekranı | Taranmış test sayfaları çevriliyor, şüpheli yerler işaretli |
| A6 ✔ | Telefon uyumu, hız, iki dil, yayın; sitede depoya bağlantı (Texo'nun lisansı ister) | Site herkese açık adreste çalışıyor |
| A7 ✔ | Yeni arayüz: ayarlar ile sayfa yan yana, telefonda alt sekmeler, yeni açılış ekranı | Ayar değişince sayfa, hiç kaydırmadan gözün önünde değişiyor |
| A8 ✔ | Sayfa seçme, sayfada kelime ve formül düzeltme, birden fazla yazı, taranmış kâğıt görünümü ve resim indirme | Değişen kelime yalnızca kendi satırını kaydırıyor, hiçbir sembol kaybolmuyor; Chromium, Firefox ve WebKit'te deneniyor |
| A9 ✔ | Doğal yazı: serbest satırlar, yorulma, mürekkep farkı, karalama | Satır başları ayrışıyor ama sütunlar karışmıyor, kâğıttan taşma ve kayıp sembol yok |

A2 ile gerçek dosyalarda kullanılabilen bir sürüm oldu. Kullanıcının istediği tam ilk sürüm A6 ile çıktı. Bundan sonrası kullanıcının gerçek dosyalarında, kâğıdında ve telefonunda gördüğü sorunlarla belirlenir.

## Riskler

- **Taranmış sayfalar.** Formüllü ölçümler bilgisayarda üretilmiş taramalarla yapıldı; formül içeren gerçek bir taranmış kitap veya telefon fotoğrafı henüz denenmedi. El yazısı sayfa okutulamaz: modeller basılı yazı içindir. 305 MB'lık araçlar eski telefonlarda belleğe sığmayabilir.
- **Nadir fontlar.** Computer Modern, Latin Modern, tx, px, Pazo, Euler, Times ve Unicode matematik fontu denendi. Tabloda olmayan bir fontta sembol adı veya Unicode bilgisi de yoksa o sembol "tanınmayan" listesine düşer.
- **İki sütunlu sayfada defter düzeni.** Okuma sırasını bulmak hataya açık. Denenen makalelerde bakılan sayfalarda doğru çıktı; alışılmadık düzende yanlış çıkarsa kullanıcı bölümlerin sırasını elle değiştirebiliyor.
- **Çizim yorgunluğu.** Alfabe yarıda bırakılıp sonra sürdürülebilir, her çizim anında kaydedilir.
