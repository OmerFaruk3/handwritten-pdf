# handwritten-pdf

PDF'leri kendi el yazına çeviren web sitesi. Denklemler ve matematik sembolleri önceliklidir. Her şey tarayıcıda çalışır, dosyalar cihazdan çıkmaz.

Durum: geliştiriliyor. Şu an çalışanlar:

- LaTeX ve Word'den çıkan PDF'leri, sayfa düzenini bozmadan el yazısına çevirip indirme
- Ekranda harf çizme; çizilmeyen sembolleri hazır el yazısıyla tamamlama
- Yazdırılabilir şablonu doldurup fotoğrafından harfleri alma
- Her harfi biraz farklı yazma, dağınıklık, kalem ve mürekkep ayarı

Henüz yok: defter düzeni, taranmış PDF. Ayrıntılar: [PLAN.md](PLAN.md).

```bash
npm ci
npm run dev
```

Hazır el yazısının kaynağı ve lisansı: [src/hand/LICENSE-ready.txt](src/hand/LICENSE-ready.txt).
