# Menjaga gaya cerita saat ganti model

Prioritasnya adalah diksi yang bisa dipahami dalam sekali baca setelah pindah dari Hydrogen. Pembaca perlu langsung tahu siapa yang bertindak dan benda mana yang dimaksud. Gemini dan Claude dikecualikan dari perubahan.

## Temuan

- **Pakai kata yang akrab dan rujukan yang dekat.** Pilih kata kerja yang menunjukkan tindakan. Sebut kembali nama atau bendanya saat kata ganti seperti “dia”, “itu”, atau “-nya” punya lebih dari satu kemungkinan. Sebutan yang konsisten membantu pembaca mengenali benda penting tanpa menebak apakah istilah baru menunjuk ke hal yang sama. [Purdue OWL, Sentence Clarity](https://owl.purdue.edu/owl/general_writing/mechanics/sentence_clarity.html) · [Australian Government Style Manual, Plain Language](https://www.stylemanual.gov.au/accessible-and-inclusive-content/plain-language)
- **Bawa adegan aktif bersama fakta cerita.** Re3 memasukkan potongan prosa terakhir, keadaan terkini, dan rencana cerita setiap kali membuat kelanjutan. Evaluator manusia menilai alurnya lebih koheren daripada pembanding dari model dasar yang sama. Sistem penelitian itu juga merangking dan menyunting hasil, sehingga hasilnya belum mengukur dampak potongan prosa saja. Di Panggung Cerita, `current_scene` memberi posisi dan contoh suara yang dekat dengan aksi, sementara world bible, state, dan log menyimpan kanon lintas giliran. [Re3, EMNLP 2022](https://aclanthology.org/2022.emnlp-main.296/) · [Server Panggung Cerita](../server.ts)
- **Tentukan seperti apa prosa yang jelas.** Beri arahan berupa perilaku yang bisa diperiksa. Mulai dari akibat aksi pemain, sebut siapa yang bertindak saat rujukan kata ganti bisa kabur, dan tunjukkan pengaruh dialog terhadap situasi. Mistral menyarankan instruksi spesifik, terstruktur, dan konsisten. Panduan OpenAI juga menganjurkan memisahkan instruksi, contoh, dan konteks. Keduanya relevan untuk CLI dengan satu prompt teks yang memuat aturan dan data cerita. [Mistral Prompting](https://docs.mistral.ai/inference/prompting) · [OpenAI Prompt Engineering](https://developers.openai.com/api/docs/guides/prompt-engineering)
- **Gunakan prosa yang sudah terbit sebagai acuan suara.** Minta model mengikuti sudut pandang, tingkat keformalan, dan pola bicara NPC dari adegan yang sedang berjalan. Panduan OpenAI menjelaskan bahwa contoh dapat membantu model menangkap pola keluaran. Studi EMNLP 2025 menemukan bahwa beberapa contoh pun belum menjamin imitasi gaya informal yang bernuansa. Studi itu menilai tulisan sehari-hari, sehingga hasilnya belum menjawab kasus cerita interaktif berbahasa Indonesia. [OpenAI Prompt Engineering](https://developers.openai.com/api/docs/guides/prompt-engineering) · [Wang dkk., Findings of EMNLP 2025](https://aclanthology.org/2025.findings-emnlp.532/)
- **Perjelas taruhannya sebelum memberi pilihan.** Pembaca perlu tahu apa yang bisa dicoba dan risiko yang masuk akal berdasarkan hal yang sudah terlihat di adegan. Choice of Games menekankan konsekuensi yang nyata dan informasi yang cukup agar pemain dapat menimbang opsi. [Choice of Games](https://www.choiceofgames.com/2010/03/5-rules-for-writing-interesting-choices-in-multiple-choice-games/)

## Penerapan di Panggung Cerita

Sebelumnya, prompt lengkap membawa adegan aktif, world bible, state, dan log. Saat sesi dilanjutkan, Pencerita menerima aksi dan pengaturan singkat. Pencocokan sesi berdasarkan agent dan bahasa memungkinkan dua ID model dari CLI yang sama memakai sesi sebelumnya. Itu salah satu jalur yang dapat menjelaskan perbedaan setelah ganti model. Belum ada sampel sebelum dan sesudah dari kejadian yang dilaporkan untuk memastikan penyebabnya. [Pembuatan prompt dan giliran](../server.ts)

Blok arahan narasi meminta kata sehari-hari, kata kerja konkret, dan sebutan yang konsisten. Saat dua tokoh atau benda sama-sama mungkin dirujuk, nama tokoh atau benda diulang di dekat tindakan atau dialog. Istilah khas dunia cerita dikenalkan lewat detail konkret saat istilah itu muncul. Contoh di prompt menunjukkan bagaimana nama tokoh dan sebutan benda bisa diulang secara wajar. Model diminta memeriksa rujukan sekali lagi sebelum mengirim adegan. [Arahan diksi pencerita](../story.ts) · [Pembuatan prompt dan giliran](../server.ts)

Panduan diterapkan pada pembuatan dan kelanjutan adegan untuk Codex dengan model bawaannya serta pilihan model yang memenuhi syarat di CLI lain. Gemini, Claude, pilihan otomatis, dan model yang ditentukan di luar Studio seperti pada Freebuff memakai prompt biasa. Studio mengenali keluarga model dari ID yang dikirim, sehingga alias buatan provider yang menyembunyikan keluarga model bisa lolos dari deteksi. [Daftar model Antigravity](https://antigravity.google/docs/models/) · [Pemilihan model OpenCode](https://opencode.ai/docs/models/)

Pada contoh ini, pemain menyelipkan tiket di engsel pintu. Prosa langsung menunjukkan akibatnya.

> Ujung tiket terjepit begitu pintu menutup. Rani tarik kertasnya pelan. Dari balik pintu, gagang bergerak turun.
>
> “Ada orang,” katanya.

Dua aksi yang muncul dari situasi itu adalah menahan gagang agar pintu tetap tertutup atau mundur ke balik loket agar bisa melihat siapa yang keluar.

## Cara menilai perubahan

Bandingkan prompt lama dan baru pada model tujuan yang sama, dengan aksi dan kanon yang sama. Pakai beberapa adegan bahasa Indonesia dan Inggris. Cakup kasus dialog dengan beberapa NPC, hasil aksi bebas, perpindahan tempat, serta giliran sesudah ganti model dalam CLI yang sama. Acak urutan hasil dan minta pembaca memilih versi yang lebih mudah dilanjutkan. Evaluasi tugas menulis seperti WritingBench menilai beberapa aspek keluaran secara terpisah. Panduan evaluasi OpenAI menganjurkan kasus yang mewakili penggunaan nyata dan penilaian manusia. [WritingBench, NeurIPS 2025](https://proceedings.neurips.cc/paper_files/paper/2025/hash/4aedf0cba303537fcb6cf948bb41b2df-Abstract-Datasets_and_Benchmarks_Track.html) · [OpenAI Evaluation Best Practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices)

| Kriteria | Yang diperiksa |
| --- | --- |
| Keterbacaan | Kata-katanya mudah dipahami. Nama atau sebutan benda konsisten. Pelaku, pembicara, dan rujukan kata ganti jelas tanpa baca ulang paragraf sebelumnya. |
| Kesinambungan | Bahasa, sudut pandang, dan suara NPC mengikuti adegan aktif. Barang, relasi, dan kejadian yang relevan tetap konsisten. |
| Pilihan | Pemain bisa membedakan tujuan dan risiko tiap aksi dari informasi yang ada di adegan. |
| Kontrak aplikasi | Parser menerima respons, state diperbarui secara konsisten, dan konfirmasi yang masih tertunda mempertahankan adegan aktif. |

Smoke test dengan CLI simulasi bisa membuktikan prompt dan jalur sesi yang dipakai. Penilaian keterbacaan membutuhkan keluaran model sungguhan.

Uji Codex pertama dengan adegan kantor pos sintetis berfokus pada akibat aksi. Kedua keluaran lolos parser, menjelaskan bagaimana tiket mengganjal kunci, dan memberi tiga pilihan. Panjang paragraf pembuka berbeda. Uji itu dilakukan sebelum panduan difokuskan pada diksi dan belum menilai apakah pembaca perlu membaca ulang.

Uji diksi pada adegan yang sama menghasilkan sebutan “tiket biru” yang konsisten, tetapi masih menumpuk nama bagian pintu. Setelah arahan ditambah contoh yang menyebut akibatnya dalam kata sehari-hari, keluaran berikutnya menunjukkan urutan lewat kalimat “Tiket biru melengkung. Kunci berhenti di tengah putaran.” Istilah “lidah kunci” masih muncul. Kedua uji diksi lolos parser dan belum melibatkan pembaca.
