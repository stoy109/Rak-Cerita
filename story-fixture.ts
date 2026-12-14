import { initial } from "./example";
import { bibleHeadings, storySettings, defaultBrief } from "./story";

export const openingProse = "Di bengkel, sekrup-sekrup bergetar.\n\nBunyi itu berhenti begitu pintu ditutup. "
  + "Di atas meja, sebuah surat licin meluncur sendiri ke arah tungku. Nara menahan ujungnya dengan tang, "
  + "tapi cap lilinnya mulai memerah. Di luar, petugas loket menggedor pintu dan meminta kunci cadangan. "
  + "Pegangan pintu tertekuk. Nara menoleh ke jendela yang cuma muat satu orang. Tangnya mulai panas. "
  + "Di lantai, air masuk dari celah bawah pintu dan mengalir ke sepatu Nara. "
  + "Lu bisa menarik surat itu dengan kain, tapi capnya mungkin pecah. "
  + "Kalau lu kasih kunci ke petugas, suratnya aman sebentar dan dia bisa menyegel seluruh bengkel. "
  + "Nara menggeser kakinya dari genangan. Petugas berhenti menggedor. Kunci di saku lu ikut bergetar.\n\n"
  + "Sebuah benda logam jatuh di lorong. Lewat celah pintu, lu melihat petugas itu berlutut untuk memungutnya. "
  + "Dia memegang stempel bundar yang biasa dipakai loket untuk menolak pengiriman. "
  + "Di gagangnya ada tali biru, sama seperti tali yang mengikat kotak surat dari gudang timur. "
  + "Dia menarik tangannya sebelum sempat melihat lu, tapi meninggalkan stempel itu tepat di tengah celah. "
  + "Nara mengangkat tangnya sedikit. Cap surat jadi cair di bagian tepi. "
  + "Di bawah lilin yang menetes ada huruf yang tadi tertutup. Lu mengenali tulisan tangan orang yang pagi tadi membayar ongkos kirim dengan uang pas.\n\n"
  + "Jendela berderak. Di bawahnya ada kanopi warung yang masih basah. "
  + "Dari luar jendela, pedagang itu melempar gulungan kain ke dalam bengkel. Gulungannya membentur kaki meja dan berhenti beberapa jengkal dari genangan. "
  + "Nara menahan napas saat api menyambar ujung surat. Pintu belakang terbuka sedikit karena angin, meninggalkan celah yang cukup buat satu orang lewat. "
  + "Dari gang belakang terdengar roda gerobak berhenti persis di depan ambang pintu.";

export function forgeFixture(title: string) {
  const draft = structuredClone(initial);
  const sections = [
    "Misteri di bengkel surat.\n### Kontrak Genre\n- Konflik inti: surat\n- Komplikasi sah: segel\n- Dilarang: alien\n- Ritme: stabil\n- Diksi: santai",
    "Surat bisa membaca alamat dengan panas. Setiap alamat yang terbaca menghabiskan satu cap lilin.",
    ["Arsip", "Loket", "Kurir", "Bengkel"].map(name =>
      `- ${name} mencari surat, memeriksa segel, dan akan mengunci rute jika waktu habis.`).join("\n"),
    "- Nara ingin membuka surat, takut ketahuan, punya kunci rahasia, dan selalu mengetuk meja.",
    "Kurir yang cekatan dan gampang panik. Surat harus diselamatkan sebelum rute ditutup.",
    Array.from({ length: 6 }, (_, index) => `${index + 1}. Fakta rahasia ${index + 1}\n`
      + "   - Nara mengenali cap.\n   - Rak surat punya bekas gores.\n   - Daftar alamat memuat kode.").join("\n"),
    "Stat keberanian, inventaris, relasi Nara, penanda, dan clock ancaman.",
    "Beri pilihan berisiko, jaga kanon, dan sediakan status, recap, serta ooc:."
  ];
  draft.bible = `# ${title}\n\n` + bibleHeadings.map((heading, index) => `## ${heading}\n${sections[index]}`).join("\n\n");
  draft.scene.beats = [{ type: "thought", text: "Dengar." }, { type: "narration", text: openingProse }];
  draft.state.stats = ["Keberanian 2"];
  draft.state.relationships = ["Nara: waspada"];
  draft.state.clocks.push({ name: "Loket ditutup", value: 0, max: 8 });
  draft.state.settings = storySettings(defaultBrief);
  return draft;
}
