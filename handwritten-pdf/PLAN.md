# PDF'i kendi el yazına çeviren site: plan

Son güncelleme: 31 Aralık 2026. Durum: A0 bitti, sırada A1.

## Hedef

Herkesin kendi el yazısını bir kez tanıtıp herhangi bir PDF'i o yazıya çevirebildiği bir web sitesi. Örnek alınan sitelerden farkı, denklemlerin de eksiksiz ve kullanıcının kendi eliyle yazılmış görünmesi.

## Alınan kararlar

| Konu | Karar | Kaynak |
|---|---|---|
| Öncelikli PDF'ler | LaTeX not ve makaleleri, taranmış PDF'ler | Kullanıcı |
| Harf girişi | Ekranda çizim ve kâğıt şablonu, ikisi de ilk sürümde | Kullanıcı |
| Sayfa düzeni | PDF ile aynı düzen ve defter kâğıdı, ikisi de ilk sürümde | Kullanıcı |
| Kodun yeri | https://github.com/OmerFaruk3/handwritten-pdf (herkese açık) | Kullanıcı |
| Koda ekleme | Claude depoyu okuyabiliyor, yazamıyor (izin kuruluş yöneticisinde). Aşama sonunda zip verilir, kullanıcı GitHub'a yükler | Zorunluluk |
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

1. TeX font adı + karakter kodu tablosu. TeX fontlarında PDF'in Unicode bilgisinden önce gelir, çünkü o bilgi yanlış okunabiliyor.
2. Karakterin font içindeki adı.
3. PDF'in Unicode bilgisi.
4. Şekil eşleştirme: çizim yolu, bilinen sembollerin yollarıyla karşılaştırılır. Tanınmayan fontlar için.
5. Hiçbiri tutmazsa şekil, kullanıcının kalem kalınlığıyla çizilir ve "tanınmayanlar" listesinde gösterilir.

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
- **Hazır set:** Çizilmeyen semboller, kullanıcının kalem kalınlığına ve eğimine uydurulmuş hazır el çizimleriyle tamamlanır.

Harfler için 3, semboller için 1-2 örnek istenir. Ekrandan kalem hareketi ve basınç, kâğıttan mürekkebin dış hattı saklanır. Kâğıt şablonunda köşe işaretleri bulunur, fotoğraf bunlarla düzeltilir.

### 4. Doğal görünüm

- Aynı harfin farklı örnekleri arasında geçiş; aynı örnek art arda gelmez.
- Her harfte yumuşak ve küçük şekil bozulması. Titreme değil, yavaş değişen bir sapma.
- Satır boyunca hafif dalgalanma, kelime aralığında ve mürekkep kalınlığında değişim.
- Denklemlerde sınır daha dar: üs ile alt simge birbirine girmez, `=` ile `−` okunur kalır.
- "Dağınıklık" ayarı ve sabit bir başlangıç sayısı: önizleme ile indirilen dosya aynı olur, "yeniden yaz" düğmesi yeni bir çeşitleme üretir.

### 5. Sayfa düzeni

- **PDF ile aynı:** Sembol kendi kutusuna oturtulur. Harf genişliği farkı kelime içinde dağıtılır. Resimler, tablolar ve renkler korunur, eski metin dosyada kalmaz.
- **Defter:** Paragraflar çizgili, kareli veya düz kâğıda yeniden akar. Satır içi formül bölünmez kutu, ayrı satırdaki denklem tek parça olarak taşınır. Tablo ve şekiller olduğu gibi yerleştirilir.

### 6. Taranmış PDF

Görüntü düzeltme → metin, formül ve resim bölgelerini ayırma → metin için Tesseract (Türkçe, İngilizce) → formül için LaTeX üreten model → MathJax ile yerleşim → Sahne.

Bu yol LaTeX PDF'lerdeki kadar kesin olamaz. Bu yüzden kullanıcı formüle tıklayıp düzeltebilir ve modelin emin olmadığı yerler işaretlenir.

## Araçlar

| İş | Araç | Lisans |
|---|---|---|
| Arayüz | Vite, React, TypeScript | MIT (Vite, React) |
| PDF okuma | pdf.js | Apache-2.0 |
| PDF yazma | pdf-lib | MIT |
| Formül yerleşimi | MathJax 4 | Apache-2.0 |
| Kalem çizgisi | perfect-freehand | MIT |
| Metin OCR | tesseract.js | Apache-2.0 |
| Model çalıştırma | onnxruntime-web | MIT |
| Formül modeli | Seçilmedi. Adaylar: Texo, TexTeller, PP-FormulaNet-S | A1'de doğrulanacak |

MuPDF kullanılmayacak: AGPL lisansı sitenin kodunu da aynı lisansla açmayı gerektirebilir ve denemede CMEX sembollerini tanıyamadı.

## Aşamalar

Her aşama ayrı bir sohbette yapılabilir. Aşama sonunda bu dosya ve `CLAUDE.md` güncellenir.

| # | İçerik | Bitti sayılması için |
|---|---|---|
| A0 ✔ | Proje iskeleti, PDF açma ve önizleme, otomatik testler, görsel kontrol skill'i | Site bir PDF açıp gösteriyor, testler geçiyor |
| A1 | Sembol çıkarma, parça birleştirme; ayrıca formül modeli denemesi | Test sayfası ve 4 makalede kayıp sembol 0; her karakter ya tanınmış ya da listelenmiş |
| A2 | Ekranda çizim, alfabe, rastgeleleştirme, aynı düzende çıktı | Kullanıcı kendi yazısıyla bir ders notunu çevirip indirebiliyor |
| A3 | Kâğıt şablonu ve fotoğraftan okuma | Telefonla çekilmiş dolu şablon doğru harflere ayrılıyor |
| A4 | Defter düzeni | Denklemler bölünmeden, okuma sırası bozulmadan akıyor |
| A5 | Taranmış PDF ve formül düzeltme ekranı | Taranmış test sayfaları çevriliyor, şüpheli yerler işaretli |
| A6 | Telefon uyumu, hız, iki dil, yayın | Site herkese açık adreste çalışıyor |

A2 sonunda gerçek dosyalarla kullanılabilen bir sürüm olur. Kullanıcının istediği tam ilk sürüm A6 sonunda çıkar.

## Riskler

- **Taranmış denklemler (en büyük belirsizlik).** Model doğruluğu ve lisansı henüz denenmedi. A1'de küçük bir denemeyle ölçülecek; yetersizse A5'in kapsamı kullanıcıyla konuşulacak. Model dosyası büyük olduğundan yalnızca taranmış PDF açılınca indirilir (Texo için yaklaşık 80 MB belirtiliyor).
- **TeX dışı fontlar.** Kesin sonuç bir sayfada ve Computer Modern/AMS fontlarında ölçüldü. Denenen makalelerden biri farklı fontlar (`txsy`, `txex`, `rtxmi`) kullanıyor; onlar için ek tablo veya şekil eşleştirme gerekiyor.
- **İki sütunlu sayfada defter düzeni.** Okuma sırasını bulmak hataya açık. Kullanıcı blok sırasını elle değiştirebilecek.
- **Çizim yorgunluğu.** Alfabe yarıda bırakılıp sonra sürdürülebilir, her çizim anında kaydedilir.
