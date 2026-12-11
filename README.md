<p align="center">
  <img src="public/panggung-cerita-mark.svg" width="72" height="72" alt="Ikon panel cerita Panggung Cerita">
</p>

<h1 align="center">Panggung Cerita</h1>

<p align="center">
  Fiksi interaktif di browser. Agent jadi GM, lo yang menentukan aksi.
</p>

<p align="center">
  <a href="#pasang-dan-main">Pasang &amp; main</a> ·
  <a href="#atur-studio">Atur Studio</a> ·
  <a href="#save-cerita">Save cerita</a> ·
  <a href="#main-dari-hp">Main&nbsp;dari&nbsp;HP</a>
</p>

<p align="center">
  <img src="public/peron-nol.webp" width="560" alt="Ilustrasi Peron Nol, kereta gelap berhenti di peron saat hujan">
</p>

> Papan jadwal sudah padam. Di genangan antara rel, lampu sebuah kereta masih bergerak. Pintu gerbong terbuka. Lo mau ngapain?

Di **Peron Nol**, lo bisa coba dua giliran tanpa login. Di cerita buatan lo sendiri, GM menyiapkan dunia, memerankan tokoh lain, dan mencatat konsekuensi tindakan lo. Pilih aksi yang tersedia atau tulis aksi sendiri.

## Pasang dan main

1. Pasang **Bun** sesuai sistem operasi lo. [Panduan instalasi Bun](https://bun.com/docs/installation)
2. Dari halaman repo ini, pilih **Code → Download ZIP**, lalu ekstrak. Kalau pakai Git, clone URL yang ditampilkan di menu **Code**.
3. Buka terminal di folder yang berisi `package.json` dan jalankan perintah berikut.

   ```sh
   bun --version
   bun install
   bun run start
   ```

4. Buka [Rak Cerita](http://127.0.0.1:3030/) dan pilih **Peron Nol** buat pemanasan. Biarkan terminal server tetap jalan selama lo main.

## Atur Studio

### Pilih siapa yang jadi GM

Untuk bikin cerita baru atau memilih aksi bebas, pasang dan login ke salah satu CLI pencerita. CLI mesti bisa dipanggil dari terminal tempat server dijalankan. Pilihannya **Codex CLI**, **Claude Code**, **Antigravity CLI (`agy`)**, **OpenCode**, **Cursor Agent**, dan **Freebuff**.

Pilih agent dan model lewat **Studio → Pencerita** atau saat klik **Buat cerita**. Aplikasi menyimpan pilihan model per agent di browser. **Default CLI** mengikuti konfigurasi CLI, dan **Masukkan ID model…** menerima ID yang belum muncul di daftar.

Pilih **Studio → Bahasa** untuk beralih antara Indonesia dan Inggris. Pilihan tersimpan di browser dan berlaku untuk tampilan, prompt GM dan Designer, serta bahasa cerita baru. Cerita yang sudah berjalan mengikuti bahasanya sendiri.

Setelah cerita maju, klik **Kembali ke pilihan sebelumnya** di bawah pilihan untuk membatalkan satu giliran. Studio memulihkan adegan, pilihan, dan state sebelumnya. Aksi yang dibatalkan masuk arsip `logs/undone-*.md`. Cerita lama mulai punya titik rollback setelah menyelesaikan satu giliran baru.

Di **Studio → Limit agent**, pilih CLI lalu klik **Cek limit**. Codex menampilkan pemakaian sesuai jendela akun, sementara Antigravity menampilkan sisa kuota per kelompok model. Claude Code, Cursor Agent, OpenCode dan Freebuff punya tautan atau perintah untuk cek limit di sumbernya. Untuk OpenCode dan Freebuff dengan provider sendiri, cek limit di dashboard provider model.

Kalau pakai **Freebuff**, pilih model lewat `/model` di terminal. Studio menyiapkan prompt setelah lo klik **Mulai** atau kirim aksi. Salin prompt ke Freebuff, lalu tempel balasan JSON-nya kembali ke Studio. [Panduan Freebuff CLI](https://docs.freebuff.page/cli/)

### Buka adegan pertama

- **Dipandu** cocok kalau lo baru punya satu kalimat premis. Tulis premis, lalu pilih nada, protagonis, kesulitan, rating, dan judul opsional.
- **Tempel prompt** menerima brief lo sendiri hingga 32.000 karakter. Tulis arah yang jelas, misalnya `Tone: gelap` dan `Rating: pg13`.

GM membangun dunia dan taruhannya, lalu membuka adegan dengan 2–4 pilihan. Targetnya 200–400 kata per giliran. Pilih aksi atau isi kolom aksi bebas. Kalau perlu berhenti sebentar, perintah ini tersedia di kolom yang sama.

| Perintah | Hasil |
| --- | --- |
| `status` | Lihat stat, inventaris, relasi, penanda, dan tekanan sekarang. |
| `recap` | Ingat kejadian terakhir, urusan terbuka, dan situasi sekarang. |
| `ooc: ...` | Tanya GM di luar cerita tanpa memajukan giliran. |

### Pilih tampilan adegan

**Studio → Designer adegan** punya pilihan agent dan model sendiri. Kalau aktif, Designer membuat visual HTML/CSS setelah GM menyelesaikan naskah. Klik **Desain adegan ini** untuk membuat ulang visual adegan aktif atau membuka alur Freebuff manual. Prosa tetap tersedia saat Designer nonaktif atau visualnya gagal tampil.

> [!TIP]
> Untuk **Pencerita**, rekomendasi saat ini adalah **Gemini Hydrogen** dan **Muse**. Lo bisa coba model lain dari pemilih model di Studio.
>
> Buat **Designer**, coba model kecil yang cepat seperti Muse Ember atau model kecil yang fokus ke coding. Tugasnya mengubah naskah yang sudah jadi ke HTML/CSS, jadi model yang lebih cepat cocok buat alur ini.

## Save cerita

Setiap cerita disimpan di satu folder dalam `stories/`. Rak Cerita menemukan folder dari `world_bible.md`. Nama folder jadi ID, dan heading pertama di world bible jadi judul.

| File atau folder | Isinya |
| --- | --- |
| `world_bible.md` | Aturan dunia, faksi, NPC, dan kanon. |
| `state.md` | Giliran, inventaris, relasi, dan tekanan terkini. |
| `current_scene.md` | Adegan, opsi aktif, dan konfirmasi aksi yang tertunda. |
| `logs/` | Riwayat giliran buat rekap dan konteks GM. |
| `scene_design.json` | Visual untuk adegan yang cocok. |

Salin folder cerita selengkapnya untuk backup. Kalau mau pindah tempat simpan, set `STORY_DIR` saat menjalankan Bun. Jalankan satu proses server per direktori cerita. Saat mengedit state atau adegan secara manual, data yang dibaca aplikasi ada di blok JSON terakhir pada file Markdown.

> [!NOTE]
> `stories/` dan `.env.local` di-ignore Git. Saat repo dibagikan, save dan konfigurasi lokal tetap di mesin lo. Server membuat demo Peron Nol dari kode saat pertama jalan.

## Main dari HP

Pakai jaringan rumah atau jaringan lokal yang lo percaya.

1. Sambungkan HP dan komputer server ke jaringan lokal yang sama. Ambil alamat IPv4 privat komputer pada interface yang ingin dipakai. Di Linux, lihat dengan `ip -br addr`.
2. Di `.env.local`, isi `LAN_HOST` dengan IP privat tadi. Di Linux, lo juga bisa pakai `LAN_INTERFACE` agar Bun memilih IPv4 interface itu saat start.
3. Isi `LAN_PASSWORD` dengan password unik minimal 16 karakter tanpa spasi, lalu restart `bun run start`.
4. Buka alamat LAN yang tercetak di terminal dari HP. Masuk sebagai **`cerita`** dengan password tadi.

Akses LAN memakai HTTP. Untuk akses HTTPS lewat Tailscale, isi `TAILSCALE_ORIGIN` dengan URL HTTPS `.ts.net` dan `TAILSCALE_USER` dengan login Tailscale yang diizinkan. Jalankan Bun, lalu `tailscale serve --bg http://127.0.0.1:3030`. [Panduan Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)

## Di balik panggung

<details>
<summary>Format adegan, efek, dan panduan agent</summary>

- Saat sesi baru, GM menerima panduan craft, adegan aktif, dan catatan kanon. Model yang memakai panduan prosa juga menerima adegan aktif di setiap giliran. Saat lo pindah ke, dari, atau antar model yang memakai panduan ini, GM memulai sesi baru dari kanon. Lihat [panduan craft](skills/interactive-story-craft.md) dan [riset gaya pencerita](docs/storyteller-writing-research.md).
- Naskah baru dikirim sebagai `scene.passages`. Format beat lama seperti `narration`, `dialogue`, `thought`, `system`, `shout`, `entrance`, `bleed`, dan `spacer` masih bisa dibaca. Ukuran spacer bisa `short`, `medium`, atau `tall`. Efek kata tersedia lewat `[[blood|darah]]` dan `[[whisper|jangan bersuara]]`.
- Designer menerima [panduan visual](skills/designer/SKILL.md). Reader mengisi slot `<story-beat>` dari naskah, lalu menampilkan layout di iframe terisolasi. Animasi `data-reveal` memakai GSAP dan mengikuti pengaturan reduced motion. Google Fonts opsional dan membutuhkan koneksi internet.
- `scene.theme` mengatur palet pembuka. Format beat lama juga menerima `beat.theme`. Pilih `dawn`, `day`, `dusk`, atau `night`.
- Set `PORT` untuk mengganti port. Gunakan `STORY_CRAFT_PATH` atau `DESIGNER_SKILL_PATH` untuk memakai panduan sendiri.

</details>

Jalankan `bun run dev` untuk mode watch dan `bun test` untuk smoke test dengan CLI simulasi.

Ilustrasi Peron Nol dibuat dengan ImageGen. Lisensi Barlow Condensed, DM Sans, dan Hanuman ada di [`public/fonts/`](public/fonts/).
