<p align="center">
  <img src="public/panggung-cerita-mark.svg" width="72" height="72" alt="Ikon panel cerita Panggung Cerita">
</p>

<h1 align="center">Panggung Cerita</h1>

<p align="center">
  Fiksi interaktif di browser, Linux, dan Windows. Agent jadi GM, lo yang menentukan aksi.
</p>

<p align="center">
  <a href="#unduh-aplikasi-desktop">Unduh desktop</a> ·
  <a href="#versi-web">Jalankan web</a> ·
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

### Unduh aplikasi desktop

Buka [GitHub Releases](https://github.com/stoy109/Rak-Cerita/releases/latest) dan pilih satu installer di bagian **Assets**, atau pakai tautan langsung di bawah. Lo bisa unduh tanpa login GitHub.

| Sistem | File | Cara pakai |
| --- | --- | --- |
| Windows x64 | [`Panggung-Cerita-Windows-x64-Setup.exe`](https://github.com/stoy109/Rak-Cerita/releases/latest/download/Panggung-Cerita-Windows-x64-Setup.exe) | Jalankan installer untuk akun lo. |
| Windows x64 | [`Panggung-Cerita-Windows-x64-Installer.msi`](https://github.com/stoy109/Rak-Cerita/releases/latest/download/Panggung-Cerita-Windows-x64-Installer.msi) | Alternatif untuk instalasi lewat Windows Installer. Pilih satu installer saja. |
| Linux x64 | `Panggung-Cerita-Linux-x64.AppImage` | Beri izin eksekusi lalu buka. Lihat [petunjuk Linux](#desktop-linux-dengan-tauri-v2) kalau FUSE tidak tersedia. |

Bun dan CodexBar sudah ada di paket desktop. Di Windows, WebView2 diperlukan untuk tampilan. [WSL hanya dipakai untuk integrasi CodexBar](#windows-dan-cursor). Setelah aplikasi terbuka, pilih **Peron Nol → Buka buku → Baca cerita**. Kalau mau membuat cerita sendiri, [atur pencerita di Studio](#atur-studio).

Untuk verifikasi, unduh [SHA256SUMS](https://github.com/stoy109/Rak-Cerita/releases/latest/download/SHA256SUMS) ke folder yang sama. Di Linux, jalankan `sha256sum -c --ignore-missing SHA256SUMS`. Di PowerShell, jalankan `Get-FileHash .\Panggung-Cerita-Windows-x64-Setup.exe -Algorithm SHA256` (sesuaikan nama file untuk MSI) dan cocokkan hasilnya. Installer Windows belum ditandatangani.

### Versi web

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

Di **Studio → Limit**, pilih CLI lalu klik **Cek limit**. Codex menampilkan pemakaian sesuai jendela akun, sementara Antigravity menampilkan sisa kuota per kelompok model. Untuk Cursor, tombol ini memakai `codexbar usage --provider cursor --format json` bila CodexBar sudah tersedia dan terhubung. Paket terpisah menampilkan Auto/Composer dan API, sedangkan paket gabungan menampilkan satu angka. Persentase dari dashboard juga bisa diisi manual sampai halaman dimuat ulang. Claude Code, OpenCode dan Freebuff punya tautan atau perintah untuk cek limit di sumbernya. Untuk OpenCode dan Freebuff dengan provider sendiri, cek limit di dashboard provider model.

Kalau pakai **Freebuff**, pilih model lewat `/model` di terminal. Studio menyiapkan prompt setelah lo klik **Mulai** atau kirim aksi. Salin prompt ke Freebuff, lalu tempel balasan JSON-nya kembali ke Studio. [Panduan Freebuff CLI](https://docs.freebuff.page/cli/)

### Buka adegan pertama

- **Dipandu** cocok kalau lo baru punya satu kalimat premis. Tulis premis, lalu pilih genre, suasana, protagonis, kesulitan, rating, dan judul opsional. Pilih **Genre lain** atau **Suasana lain** buat nulis pilihan sendiri.
- **Tempel prompt** menerima brief lo sendiri hingga 32.000 karakter. Tulis arah yang jelas, misalnya `Tone: gelap` dan `Rating: pg13`.

GM membangun dunia dan taruhannya, lalu membuka adegan dengan 2–4 pilihan. Tempo **Seimbang** menargetkan 200–400 kata per giliran, **Slow burn** 300–450 kata, dan **Sat-set** 150–300 kata. Tempo juga mengatur seberapa cepat tekanan naik. Cerita lama memakai Seimbang sampai lo menggantinya di Catatan cerita atau lewat perintah.

Pilih **Karakter custom** lalu **Lanjut** untuk mengisi nama, peran, kemampuan, kelemahan, dan catatan. Kolom kosong bisa diisi GM. Tombol **Kasih saran** tersedia untuk premis dan judul jika memakai CLI selain Freebuff.

Pilih aksi atau isi kolom aksi bebas. Kalau perlu berhenti sebentar, perintah ini tersedia di kolom yang sama.

| Perintah | Hasil |
| --- | --- |
| `status` / `/status` | Lihat stat, inventaris, relasi, penanda, dan tekanan sekarang. |
| `recap` / `/recap` | Ingat kejadian terakhir, urusan terbuka, dan situasi sekarang. |
| `pace: slow-burn` / `/pace fast` | Ubah tempo tanpa menambah giliran atau log. Pilih `seimbang`, `slow-burn`, atau `sat-set`. Alias `balanced`, `slow burn`, `fast`, dan `fast-paced` juga bisa. Demo memakai tempo tetap. |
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

- Cerita baru menyimpan **Kontrak Genre** di bagian Pengaturan dalam `world_bible.md`. Isinya mengatur konflik inti, komplikasi, larangan, ritme, dan diksi. GM mengutamakan kontrak yang tersimpan. Cerita lama memakai profil yang cocok atau panduan umum tanpa mengubah bible. Profil Indonesia dan Inggris ada di [skills/genres](skills/genres). Atur `STORY_GENRES_PATH` untuk menggunakan direktori lain saat server mulai.
- Panduan prosa aktif untuk semua model dan Freebuff kecuali saat bertanya lewat OOC. Gunakan `STORY_PROSE_GUIDANCE=off` untuk menonaktifkannya.
- Saat sesi baru, GM menerima panduan craft, adegan aktif, dan catatan kanon. Model yang memakai panduan prosa juga menerima adegan aktif di setiap giliran. Saat lo pindah ke, dari, atau antar model yang memakai panduan ini, GM memulai sesi baru dari kanon. Lihat [panduan craft](skills/interactive-story-craft.md) dan [riset gaya pencerita](docs/storyteller-writing-research.md).
- Naskah baru dikirim sebagai `scene.passages`. Format beat lama seperti `narration`, `dialogue`, `thought`, `system`, `shout`, `entrance`, `bleed`, dan `spacer` masih bisa dibaca. Ukuran spacer bisa `short`, `medium`, atau `tall`. Efek kata tersedia lewat `[[blood|darah]]` dan `[[whisper|jangan bersuara]]`.
- Designer menerima [panduan visual](skills/designer/SKILL.md). Reader mengisi slot `<story-beat>` dari naskah, lalu menampilkan layout di iframe terisolasi. Animasi `data-reveal` memakai GSAP dan mengikuti pengaturan reduced motion. Google Fonts opsional dan membutuhkan koneksi internet.
- `scene.theme` mengatur palet pembuka. Format beat lama juga menerima `beat.theme`. Pilih `dawn`, `day`, `dusk`, atau `night`.
- Set `PORT` untuk mengganti port. Gunakan `STORY_CRAFT_PATH` atau `DESIGNER_SKILL_PATH` untuk memakai panduan sendiri.

</details>

Jalankan `bun run dev` untuk mode watch dan `bun test` untuk smoke test dengan CLI simulasi.

Ilustrasi Peron Nol dibuat dengan ImageGen. Lisensi Barlow Condensed, DM Sans, dan Hanuman ada di [`public/fonts/`](public/fonts/).

### CodexBar portabel

Saat `bun install` menjalankan postinstall, project mengunduh CodexBar CLI v0.87.0 dari rilis resmi GitHub untuk Linux atau macOS (x64 dan ARM64) jika belum ada di PATH. Butuh internet dan tar. SHA-256 diperiksa sebelum ekstraksi ke `node_modules/.panggung/`. Windows x64 memakai CLI Linux lewat WSL atau input manual.

Untuk melewati unduhan jalankan `PANGGUNG_SKIP_CODEXBAR=1 bun install`. Untuk mengulang instalasi jalankan `bun run setup:codexbar`, lalu mulai ulang server. Jika unduhan gagal, fitur cerita tetap bisa dipakai.

Bagikan source tanpa node_modules, data cerita, konfigurasi pribadi, atau sesi login. Penerima menjalankan `bun install` dan `bun run start` di mesin sendiri. Tombol Cek limit memakai akun Cursor di mesin server. Jika hanya membagikan URL server, pengguna URL itu bisa melihat kuota akun server.

Untuk distribusi offline CodexBar, sertakan arsip CLI asli dari [rilis v0.87.0](https://github.com/steipete/CodexBar/releases/tag/v0.87.0) di folder `vendor/` dengan nama asli, misalnya `vendor/CodexBarCLI-v0.87.0-linux-x86_64.tar.gz`. Installer memeriksa arsip lokal terlebih dahulu. Dependensi Bun lainnya masih perlu tersedia. Batas unduhan otomatis 3 menit, sedangkan `bun run setup:codexbar` memberi waktu hingga 1 jam.

## Desktop Linux dengan Tauri v2

Build lokal menghasilkan `dist-desktop/Panggung-Cerita-x86_64.AppImage`. Di GitHub Releases, file ini bernama `Panggung-Cerita-Linux-x64.AppImage`. Paket ini menyertakan Bun, CodexBar, aplikasi, font, panduan dan rak 3D. CLI pencerita seperti Cursor Agent dan Codex tetap perlu tersedia di PATH dan login untuk memakai AI. Demo Peron Nol bisa dibuka tanpa keduanya.

Target build ini Linux x86_64 dengan GTK 3, WebKitGTK 4.1, libcurl dan glibc yang kompatibel dengan mesin build. Build GitHub Actions memakai Ubuntu 24.04. Untuk menjalankan file dari terminal:

```sh
chmod +x Panggung-Cerita-Linux-x64.AppImage
./Panggung-Cerita-Linux-x64.AppImage
```

Jika FUSE tidak tersedia, gunakan `./Panggung-Cerita-Linux-x64.AppImage --appimage-extract-and-run`.

Di Windows, cerita desktop ada di `%APPDATA%\id.panggungcerita.desktop\library`. Di Linux, aplikasi menyimpan cerita di `$XDG_DATA_HOME/id.panggungcerita.desktop/library` (default `~/.local/share/id.panggungcerita.desktop/library`). Data web tetap terpisah. Server desktop hanya mendengarkan loopback pada port 30471 atau port kosong jika port itu terpakai. Port berbeda punya preferensi browser sendiri. Hanya satu proses desktop yang dapat membuka direktori data yang sama.

### Build dari source

Gunakan Bun, Rust stable (minimal 1.89), compiler C/C++, pkg-config, GTK 3 dan WebKitGTK 4.1 development, tar, serta mksquashfs dengan zstd dan opsi -offset. Di Fedora paket pengembang utamanya gtk3-devel, webkit2gtk4.1-devel, javascriptcoregtk4.1-devel, libsoup3-devel, gcc, gcc-c++, pkgconf-pkg-config dan squashfs-tools.

```sh
bun install
bun run desktop:dev
bun run desktop:build
bun run desktop:test
```

Mode dev membuka salinan sementara dari file aplikasi. Jalankan ulang setelah mengedit. Build release memakai Cargo.lock dan runtime AppImage Type 2 yang diverifikasi SHA-256. Runtime dipatok ke rilis 20251108. Tes AppImage memerlukan sesi grafis, memakai data sementara dan otomatis menutup jendela setelah buku demo terbuka sampai halaman baca.

Versi web tetap dapat dijalankan secara terpisah dengan `bun run start` atau `bun run dev`.

### Build otomatis saat push tag

Setiap push tag menjalankan [Desktop installers](https://github.com/stoy109/Rak-Cerita/actions/workflows/desktop.yml). Gunakan tag seperti `v1.2.3` supaya versi installer Windows mengikuti tag. Tag lain memakai versi dari tauri.conf.json.

Job Linux menguji versi web dan membuka demo di Xvfb. Job Windows menguji demo dari hasil ekstraksi MSI dan instalasi senyap NSIS. Setelah keduanya sukses, job publish memverifikasi commit tag serta checksum, lalu membuat GitHub Release berisi AppImage, EXE, MSI, SHA256SUMS dan catatan perubahan otomatis.

Untuk menguji build tanpa publikasi, pilih **Run workflow** dan kosongkan `release_run`. Untuk menerbitkan tag yang sudah berhasil dibangun tetapi belum punya Release, jalankan workflow dari `main` dan isi `release_run` dengan ID run push tag yang masih punya artefak. Release yang sudah ada tidak ditimpa.

### Windows dan Cursor

Jalankan `bun install` dan `bun run desktop:build` pada Windows x64 dengan Rust stable MSVC, Visual Studio C++ Build Tools dan WebView2. CLI Tauri dipanggil via Bun. Output ada di dist-desktop. Untuk pengembangan gunakan `bun run desktop:dev`.

Panggung Cerita berjalan secara native tanpa WSL. Saat pengguna menekan Cek limit untuk Cursor, aplikasi memprioritaskan CLI codexbar yang tersedia di PATH. Jika tidak ada, aplikasi mencoba CodexBar CLI Linux x64 bawaan dengan wsl.exe pada distro default. Gunakan WSL 2 dengan distro yang kompatibel (misalnya Ubuntu 24.04), akses eksekusi ke drive instalasi, dan sesi Cursor yang sudah dikonfigurasi untuk CodexBar di distro itu. Aplikasi tidak memasang WSL atau menyalin kredensial Windows ke Linux. Tanpa akses kuota, gunakan input manual di Studio.
