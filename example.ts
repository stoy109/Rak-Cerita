import type { Draft, State } from "./story";

export const title = "Peron Nol";
export const initial: Draft = {
  bible: `# Peron Nol

Horor urban Jakarta, bahasa Indonesia. Pemain menentukan tindakan dan perasaan protagonis.
Jam stasiun melompat dari 00:00 ke 00:01 begitu kereta menagih ongkos. Peron Nol hanya muncul di celah itu.
Ongkos biasanya dibayar dengan sebuah ingatan, tetapi stasiun wajib menerima benda yang teregister di loket.

- Penagih mengincar penumpang dengan tiket berstempel basah; ia memainkan bunyi bel sebelum menagih.
- Petugas arsip menginginkan buku besar kembali; ia menyimpan satu tiket cadangan di bawah papan jadwal.
- Nara ingin mencari kakaknya, takut lupa wajahnya, menyembunyikan tiket kedua dan selalu mengetuk kaca dua kali.
- Pintu gerbong, loket, papan jadwal, dan telepon dinding bisa dijelajahi dalam urutan apa pun.

## Fakta rahasia
- Tiket punya nama Nara di sisi sebaliknya.
- Bel berbunyi dari loket sebelum terdengar di gerbong.
- Arsip ongkos bisa dikoreksi dengan stempel kering.
- Nomor pintu terpantul terbalik di genangan.
- Buku besar menyebut satu ongkos belum lunas.
- Telepon dinding terhubung ke gerbong.
- Si penagih tak bisa mengambil milik orang yang tak memegang tiket.
- Kakak Nara menitipkan kancing jas pada petugas arsip.
`,
  scene: {
    title: "Kereta terakhir sudah lewat.",
    location: "Stasiun Sela, 00.13",
    beats: [
      { type: "narration", text: "Papan jadwal sudah padam. Di genangan antara rel, lampu sebuah kereta masih bergerak." },
      { type: "system", text: "Jalur 0  /  Kedatangan tanpa jadwal" },
      { type: "spacer", size: "medium" },
      { type: "bleed", text: "Pintunya terbuka." },
      { type: "narration", text: "Tiket di kursi depan masih basah oleh [[blood|darah]]. Di bawah tanggal, ada tulisan tangan yang baru saja luntur." },
      { type: "entrance", text: "Nara", character: "Nara" },
      { type: "narration", text: "Gadis berjas hujan itu mengetuk kaca dua kali. “[[whisper|Kalau ditanya, bilang kita belum kenal.]]”" },
      { type: "shout", text: "JANGAN SENTUH TIKETNYA!" }
    ],
    choices: [
      "Periksa tiket dari dekat sebelum pintunya menutup.",
      "Tanya Nara siapa yang sedang mencarinya.",
      "Susuri peron ke loket, jauh dari gerbong."
    ]
  },
  state: {
    lastBeat: "Kereta tanpa jadwal membuka pintu di Peron Nol. Nara memperingatkanmu soal tiket basah.",
    threads: ["Siapa yang meninggalkan tiket?", "Apa yang dicari Nara?"],
    stats: [], inventory: [], relationships: ["Nara waspada"], flags: [],
    clocks: [{ name: "Ongkos ditagih", value: 0, max: 4 }],
    characters: ["Nara"]
  }
};

const outcomes = [
  { title: "Tinta yang belum kering.", location: "Pintu gerbong", beat: "Di balik tiket itu ada nama Nara. Megafon memanggil nama yang sama sebelum kamu sempat mundur.", flag: "Nama Nara tertera di tiket", thread: "Cari cara membatalkan tagihan Nara" },
  { title: "Dua ketukan di kaca.", location: "Peron Nol", beat: "“Kakakku,” kata Nara. Ia menyelipkan kancing jas ke telapak tanganmu. “Dia turun di sini kemarin. Petugas loket ingat wajahnya.”", flag: "Nara mencari kakaknya", thread: "Tanyakan soal kancing di loket" },
  { title: "Ongkos dalam buku besar.", location: "Loket arsip", beat: "Laci loket mengatup terlalu cepat. Telunjukmu terjepit, tapi kamu sempat membaca catatan terakhir. Ongkos bisa dibayar dengan barang yang sudah dicatat loket.", flag: "Loket menerima benda terdaftar", thread: "Cari barang yang bisa dipakai membayar ongkos" }
];

const followups = [
  [
    ["Selipkan tiket ke bawah kaca loket agar petugas bisa membaca nama Nara.", "Kaca loket terangkat selebar jari. Petugas menarik tiket masuk, lalu membalik papan layanan. Tagihan tertunda sampai ia memeriksa tulisan yang luntur.", "Petugas menahan tiket Nara"],
    ["Panggil Nara dan lepas tiketnya sebelum megafon mengulang namanya.", "Nara melipat tiket di bawah tumitnya. Megafon terputus. Di tangannya, kamu melihat potongan tiket kedua dengan nomor gerbong yang sama.", "Nara memperlihatkan tiket kedua"]
  ],
  [
    ["Daftarkan kancing jas ke loket sebagai pengganti ongkos.", "Petugas mencatat kancing itu sebagai ongkos. Ia membiarkanmu menyentuh buku besar sebelum menyimpannya. Di samping nama kakak Nara tertulis satu nomor telepon.", "Ongkos dibayar dengan kancing"],
    ["Bawa Nara ke telepon dinding sambil menyimpan kancing.", "Nara memutar nomor yang tergores di kancing. Di seberang, seseorang mengetuk gagang telepon dua kali. Bel loket menyela sebelum ia bisa menyebut nama.", "Ketukan terdengar dari telepon"]
  ],
  [
    ["Pinjam stempel kering dengan menawarkan bantuan mengurus buku besar.", "Petugas menukar stempelnya dengan janji. Ia menunjuk gerbong tempat buku besar yang asli tertinggal. Gerbong itu gelap, tapi kenop pintunya hangat.", "Petugas meminjamkan stempel kering"],
    ["Baca pantulan stempel di kaca sebelum menyusul Nara.", "Di kaca, tulisan stempel terbaca terbalik: PINDAH JALUR. Nara menunggu di dekat pintu gerbong yang tak berkaca.", "Tulisan stempel terbaca lewat pantulan"]
  ]
];

export function demoTurn(current: State, action: number): Draft {
  if (current.turn === 1) {
    const branch = outcomes.findIndex(outcome => current.flags.includes(outcome.flag));
    const result = followups[branch]?.[action];
    if (!result) throw new Error("Pilih salah satu aksi demo atau ganti ke agent CLI di Studio.");
    const [, consequence, fact] = result;
    const paid = fact === "Ongkos dibayar dengan kancing";
    const clock = current.clocks[0]!;
    return {
      scene: {
        title: "Pintu yang kedua.",
        location: "Peron Nol",
        beats: [
          { type: "narration", text: consequence! },
          { type: "spacer", size: "medium" },
          { type: "bleed", text: "Ada yang turun." },
          { type: "narration", text: "Pintu gerbong kedua bergeser. Dari celahnya keluar seorang lelaki yang menyebut jam saat kamu tiba." }
        ],
        choices: ["Tanya lelaki itu dari mana ia tahu jam kedatanganmu.", "Ajak Nara menjauh dari pintu dan periksa papan jadwal."]
      },
      state: {
        ...current, lastBeat: consequence! + " Seorang lelaki muncul dari gerbong kedua.",
        threads: ["Kenapa lelaki itu tahu jam kedatanganmu?", ...current.threads].slice(0, 4),
        flags: [...current.flags, fact!],
        inventory: paid ? current.inventory.filter(item => item !== "Kancing jas") : current.inventory,
        clocks: paid ? [] : [{ ...clock, value: Math.min(clock.max, clock.value + 1) }]
      }
    };
  }
  if (current.turn !== 0) throw new Error("Demo selesai. Pilih agent CLI untuk meneruskan cerita.");
  const outcome = outcomes[action];
  if (!outcome) throw new Error("Demo Peron Nol memakai pilihan yang tersedia. Pilih agent CLI untuk aksi bebas.");
  const clock = current.clocks[0]!;
  const value = Math.min(clock.max, clock.value + 1);
  return {
    scene: {
      title: outcome.title,
      location: outcome.location,
      beats: [
        { type: "narration", text: outcome.beat },
        { type: "spacer", size: "short" },
        { type: "system", text: `Ongkos ditagih  /  ${value} dari ${clock.max}` },
        { type: "narration", text: "Bel loket berbunyi. Di ujung peron, petugas mengeluarkan stempel kering." }
      ],
      choices: followups[action]!.map(([choice]) => choice!)
    },
    state: {
      ...current, lastBeat: outcome.beat,
      flags: [...current.flags, outcome.flag],
      inventory: action === 1 ? [...new Set([...current.inventory, "Kancing jas"])] : current.inventory,
      relationships: action === 1 ? ["Nara mulai percaya"] : current.relationships,
      threads: [outcome.thread, ...current.threads.filter(item => item !== outcome.thread)].slice(0, 3),
      clocks: [{ ...clock, value }]
    }
  };
}
