import { translate } from "./i18n.js";

export async function responseBody(response, locale) {
  let body;
  try {
    body = JSON.parse(await response.text());
  } catch {}
  if (!response.ok || !body) {
    throw Object.assign(new Error(body?.error || translate(locale, "Permintaan gagal.") + " (" + response.status + ")"), {
      status: response.status,
      code: body?.code,
      field: body?.field
    });
  }
  return body;
}
