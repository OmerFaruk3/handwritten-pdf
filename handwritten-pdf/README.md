# handwritten-pdf

PDF'leri kendi el yazına çeviren web sitesi. Denklemler ve matematik sembolleri önceliklidir. Her şey tarayıcıda çalışır, dosyalar cihazdan çıkmaz.

Site: https://omerfaruk3.github.io/handwritten-pdf/

Neler yapar:

- LaTeX ve Word'den çıkan PDF'leri, sayfa düzenini bozmadan el yazısına çevirip indirme
- Aynı PDF'i çizgili, kareli veya düz defter kâğıdına yeniden dizme; bölümleri çıkarma ve sırasını değiştirme
- Ekranda harf çizme; çizilmeyen sembolleri hazır el yazısıyla tamamlama
- Yazdırılabilir şablonu doldurup fotoğrafından harfleri alma
- Her harfi biraz farklı yazma, dağınıklık, kalem ve mürekkep ayarı
- Satırları hizadan ayırma, sayfa sonunda yorulma, yer yer solan mürekkep, istenirse karalanmış kelimeler
- Özenli ve hızlı gibi birden fazla yazıyı ayrı ayrı saklayıp aralarında geçme
- Uzun PDF'in yalnızca istenen sayfalarını çevirme
- Sayfadaki bir kelimeye veya formüle dokunup değiştirme, silme
- Taranmış kâğıt görünümü; sayfaları resim olarak indirme
- Taranmış PDF'leri okuyup el yazısına çevirme; emin olunmayan yerleri işaretleme, kelime ve formülleri düzeltme

Taranmış PDF için okuma modelleri (305 MB) ilk kullanımda bir kez iner ve tarayıcıda saklanır. Ayrıntılar: [PLAN.md](PLAN.md).

```bash
npm ci
npm run dev
```

Hazır el yazısının kaynağı ve lisansı: [src/hand/LICENSE-ready.txt](src/hand/LICENSE-ready.txt).

Taranmış sayfaları okuyan modeller ve lisansları: [src/scan/LICENSE-models.txt](src/scan/LICENSE-models.txt). Formül modeli Texo AGPL-3.0 lisanslıdır.
