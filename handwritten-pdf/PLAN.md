# PDF'i kendi el yazına çeviren site: plan

Son güncelleme: 31 Aralık 2026. Durum: A0, A1, A2, A3 ve A4 bitti, sırada A5.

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

İki düzende de geçerli, A6'da ele alınacak: indirilen PDF'ten metin kopyalama ve arama Chrome'da doğru çalışıyor, Firefox'un görüntüleyicisi kelimeleri harf ortasından bölüyor.

### 6. Taranmış PDF

Görüntü düzeltme → metin, formül ve resim bölgelerini ayırma → metin için Tesseract (Türkçe, İngilizce) → formül için LaTeX üreten model → MathJax ile yerleşim → Sahne.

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

**Karar bekliyor (kullanıcı, A5'ten önce):** Texo daha doğru, ama AGPL lisansı projenin de aynı lisansla açık kalmasını gerektirebilir. PP-FormulaNet_plus-S'te böyle bir şart yok.

Bu yol LaTeX PDF'lerdeki kadar kesin olamaz. Bu yüzden kullanıcı formüle tıklayıp düzeltebilir ve modelin emin olmadığı yerler işaretlenir.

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
| Metin OCR | tesseract.js | Apache-2.0 |
| Model çalıştırma | onnxruntime-web | MIT |
| Formül modeli | İki aday kaldı: Texo, PP-FormulaNet_plus-S (aşağıdaki tablo) | AGPL-3.0 / Apache-2.0 |

MuPDF kullanılmayacak: AGPL lisansı sitenin kodunu da aynı lisansla açmayı gerektirebilir ve denemede CMEX sembollerini tanıyamadı.

## Aşamalar

Her aşama ayrı bir sohbette yapılabilir. Aşama sonunda bu dosya ve `CLAUDE.md` güncellenir.

| # | İçerik | Bitti sayılması için |
|---|---|---|
| A0 ✔ | Proje iskeleti, PDF açma ve önizleme, otomatik testler, görsel kontrol skill'i | Site bir PDF açıp gösteriyor, testler geçiyor |
| A1 ✔ | Sembol çıkarma, parça birleştirme; ayrıca formül modeli denemesi | Test sayfası ve 4 makalede kayıp sembol 0; her karakter ya tanınmış ya da listelenmiş |
| A2 ✔ | Ekranda çizim, alfabe, rastgeleleştirme, aynı düzende çıktı | Kullanıcı kendi yazısıyla bir ders notunu çevirip indirebiliyor |
| A3 ✔ | Kâğıt şablonu ve fotoğraftan okuma | Telefonla çekilmiş dolu şablon doğru harflere ayrılıyor |
| A4 ✔ | Defter düzeni | Denklemler bölünmeden, okuma sırası bozulmadan akıyor |
| A5 | Taranmış PDF ve formül düzeltme ekranı | Taranmış test sayfaları çevriliyor, şüpheli yerler işaretli |
| A6 | Telefon uyumu, hız, iki dil, yayın | Site herkese açık adreste çalışıyor |

A2 ile gerçek dosyalarda kullanılabilen bir sürüm oldu. Kullanıcının istediği tam ilk sürüm A6 sonunda çıkar.

## Riskler

- **Taranmış sayfalar.** Tek tek denklemlerde modeller yeterli çıktı. Belirsiz kalan: gerçek fotoğraflar ve sayfada metinle denklemi ayırmak. Model dosyası büyük olduğundan yalnızca taranmış PDF açılınca indirilir.
- **Nadir fontlar.** Computer Modern, Latin Modern, tx, px, Pazo, Euler, Times ve Unicode matematik fontu denendi. Tabloda olmayan bir fontta sembol adı veya Unicode bilgisi de yoksa o sembol "tanınmayan" listesine düşer.
- **İki sütunlu sayfada defter düzeni.** Okuma sırasını bulmak hataya açık. Denenen makalelerde bakılan sayfalarda doğru çıktı; alışılmadık düzende yanlış çıkarsa kullanıcı bölümlerin sırasını elle değiştirebiliyor.
- **Çizim yorgunluğu.** Alfabe yarıda bırakılıp sonra sürdürülebilir, her çizim anında kaydedilir.
