import { app, lanHost, lanInterface } from "./server/http";

const server = Bun.serve({ ...app, hostname: "127.0.0.1", port: Number(process.env.PORT ?? 3030) });
console.log(`Panggung cerita siap di ${server.url}`);
if (lanHost === undefined && lanInterface) {
  console.warn(`Listener Wi-Fi belum aktif. Interface ${lanInterface} belum punya IP privat. Sambungkan Wi-Fi lalu restart Bun.`);
}
if (lanHost) {
  try {
    const lan = Bun.serve({ ...app, hostname: lanHost, port: server.port });
    console.log(`Rak Cerita di Wi-Fi lokal siap di ${lan.url}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRNOTAVAIL") {
      console.error(`IP ${lanHost} tidak terpasang di mesin ini. Cek LAN_HOST atau pakai LAN_INTERFACE, lalu restart Bun.`);
    } else {
      console.error("Rak Cerita gagal membuka listener Wi-Fi lokal.", error);
    }
  }
}
