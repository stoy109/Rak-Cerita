import {
  $,
  session,
  node,
  storyHref,
  t,
  dateFormats,
  language,
  icon,
  notesDialog,
  storyLogDialog,
  api,
  storyPath,
  status
} from "./ui.js";
import { paceLabel } from "./reader-render.js";
import { syncDesignLoading } from "./design-ui.js";
import { renderStoryPicker, renderAgent } from "./agents-ui.js";
import { openStory } from "./reader.js";

function renderLibraryList() {
  const query = $("library-search").value.trim().toLocaleLowerCase("id");
  const matches = session.catalog.stories.filter((story) => story.title.toLocaleLowerCase("id").includes(query));
  const rows = matches.map((story) => {
    const row = node("li");
    const anchor = node("a", undefined, "library-row");
    anchor.href = storyHref(story.id);
    const label = node("div");
    const meta = story.turn > 0 ? t("Giliran {0}", story.turn) : story.turn === 0 ? t("Pembuka") : t("State belum terbaca");
    const updated = story.updatedAt ? " · " + dateFormats[language()].collection.format(new Date(story.updatedAt)) : "";
    label.append(node("span", story.title, "library-row-title"), node("span", meta + updated, "library-row-detail"));
    if (story.pacing) {
      const badge = node("span", paceLabel(story.pacing), "tempo-badge");
      badge.dataset.pace = story.pacing;
      badge.prepend(icon("tempo-" + { seimbang: "balanced", "sat-set": "fast", "slow-burn": "slow" }[story.pacing]));
      label.lastChild.append(badge);
    }
    const scene = node("div", story.sceneTitle ?? "", "library-row-scene");
    if (story.location) scene.append(node("span", story.location, "library-row-location"));
    const arrow = icon("arrow-right");
    arrow.classList.add("arrow-icon");
    arrow.setAttribute("aria-hidden", "true");
    anchor.append(label, scene, arrow);
    row.append(anchor);
    return row;
  });
  $("library-list").replaceChildren(...rows);
  $("library-empty").textContent = matches.length
    ? ""
    : query
      ? t("Judul itu belum ada di koleksi.")
      : t("Belum ada cerita. Buat cerita untuk mengisi rak.");
  if (!session.catalog.stories.length)
    $("library-empty").replaceChildren(
      node("strong", t("Rak masih kosong")),
      node("p", t("Buku yang lu buat muncul di sini."))
    );
  $("collection-count").textContent = query
    ? t("{0} dari {1} cerita", matches.length, session.catalog.stories.length)
    : session.catalog.stories.length === 1 ? t("1 cerita") : t("{0} cerita", session.catalog.stories.length);
}

function renderDashboard() {
  session.disposeSceneFrame?.();
  session.disposeSceneFrame = undefined;
  $("dashboard").hidden = false;
  $("reader").hidden = true;
  syncDesignLoading();
  if (notesDialog.open) notesDialog.close();
  if (storyLogDialog.open) storyLogDialog.close();
  $("open-notes").hidden = true;
  $("collection-link").setAttribute("aria-current", "page");
  document.title = t("Rak cerita | Panggung Cerita");
  session.catalog.stories.sort(
    (a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.title.localeCompare(b.title, language())
  );
  const empty = !session.catalog.stories.length;
  document.querySelector(".library-tools").dataset.empty = String(empty);
  $("library-new").classList.toggle("primary", empty);
  $("library-new").replaceChildren(icon("plus"), empty ? t("Buat cerita pertama") : t("Buat cerita"));
  $("library-index").hidden = empty;
  const shelfReady = loadBookshelf();
  $("library-search-label").hidden = session.catalog.stories.length < 3;
  renderLibraryList();
  renderStoryPicker();
  renderAgent();
  return shelfReady;
}

let bookshelf;
let bookshelfModule;
async function loadBookshelf() {
  try {
    bookshelfModule ??= import("/bookshelf.js");
    const { createBookshelf } = await bookshelfModule;
    if ($("dashboard").hidden) return;
    bookshelf ??= createBookshelf({
      storyHref,
      t,
      loadStory: (id) => api(storyPath(id)),
      deleteStory: (id) => api(storyPath(id) + "/delete", {}),
      storyDeleted: async (story) => {
        session.catalog.stories = session.catalog.stories.filter((item) => item.id !== story.id);
        if (localStorage.getItem("story-id") === story.id) localStorage.removeItem("story-id");
        if ($("dashboard").hidden) {
          renderStoryPicker();
          return;
        }
        await renderDashboard();
        status("library-status", t("{0} sudah dihapus dari rak.", story.title));
        $(session.catalog.stories.length && bookshelf ? "shelf-open" : "library-new").focus({ preventScroll: true });
      },
      showStory: (story) => {
        history.pushState(null, "", storyHref(story.id));
        openStory(story, true);
        $("scene-title").focus({ preventScroll: true });
      }
    });
    bookshelf.setStories(session.catalog.stories, localStorage.getItem("story-id"));
  } catch (error) {
    console.error(error);
    if (!$("dashboard").hidden) $("library-index").open = true;
  }
}

const recoveryDialog = $("recovery-dialog");
const purgeDialog = $("recovery-purge-dialog");
const recoveryList = $("recovery-list");
let deletedBooks = [];
let purgeTarget;
let recoveryBusy = false;
let recoveryFetch = 0;

function renderRecovery() {
  recoveryList.replaceChildren(
    ...deletedBooks.map((book) => {
      const row = node("li", undefined, "recovery-row");
      const details = node("div");
      const expires = node(
        "time",
        t("Dihapus otomatis {0}", dateFormats[language()].recovery.format(new Date(book.expiresAt)))
      );
      expires.dateTime = book.expiresAt;
      details.append(node("h2", book.title), expires);
      const actions = node("div", undefined, "recovery-actions");
      const restore = node("button", t("Pulihkan"));
      restore.type = "button";
      restore.setAttribute("aria-label", t("Pulihkan {0}", book.title));
      restore.addEventListener("click", () => changeRecovery(book, "restore"));
      const purge = node("button", t("Hapus permanen"), "recovery-remove");
      purge.type = "button";
      purge.setAttribute("aria-label", t("Hapus permanen {0}", book.title));
      purge.setAttribute("aria-haspopup", "dialog");
      purge.setAttribute("aria-controls", purgeDialog.id);
      purge.addEventListener("click", () => {
        purgeTarget = book;
        $("recovery-purge-name").textContent = book.title;
        status("recovery-purge-status");
        purgeDialog.showModal();
      });
      actions.append(restore, purge);
      row.append(details, actions);
      return row;
    })
  );
}

$("library-recovery").addEventListener("click", async () => {
  const request = ++recoveryFetch;
  recoveryList.replaceChildren();
  recoveryList.setAttribute("aria-busy", "true");
  status("recovery-status", t("Memuat buku…"));
  recoveryDialog.showModal();
  try {
    const { stories } = await api("/api/recovery");
    if (request !== recoveryFetch || !recoveryDialog.open) return;
    deletedBooks = stories;
    renderRecovery();
    status("recovery-status", stories.length ? "" : t("Folder pemulihan kosong."));
  } catch (error) {
    if (request === recoveryFetch) status("recovery-status", error.message, true);
  } finally {
    recoveryList.removeAttribute("aria-busy");
  }
});

async function changeRecovery(book, action) {
  if (recoveryBusy) return;
  recoveryBusy = true;
  const restore = action === "restore";
  const target = restore ? "recovery-status" : "recovery-purge-status";
  const activeControls = [...recoveryDialog.querySelectorAll("button"), ...purgeDialog.querySelectorAll("button")];
  for (const button of activeControls) button.disabled = true;
  status(target, restore ? t("Memulihkan buku…") : t("Menghapus permanen…"));
  try {
    const result = await api("/api/recovery/" + encodeURIComponent(book.id) + "/" + action, {});
    if (restore) {
      session.catalog.stories = session.catalog.stories.filter((story) => story.id !== result.id);
      session.catalog.stories.push(result);
      status("library-status");
      if (!$("dashboard").hidden) await renderDashboard();
      else renderStoryPicker();
    } else {
      purgeDialog.close();
    }
    deletedBooks = deletedBooks.filter((entry) => entry.id !== book.id);
    renderRecovery();
    const message = t(restore ? "{0} kembali ke rak." : "{0} sudah dihapus permanen.", book.title);
    status("recovery-status", deletedBooks.length ? message : message + " " + t("Folder pemulihan kosong."));
    $("recovery-title").focus();
  } catch (error) {
    status(target, error.message, true);
  } finally {
    recoveryBusy = false;
    for (const button of activeControls) button.disabled = false;
  }
}

$("recovery-purge-cancel").addEventListener("click", () => purgeDialog.close());
for (const dialog of [recoveryDialog, purgeDialog]) {
  dialog.addEventListener("cancel", (event) => {
    if (recoveryBusy) event.preventDefault();
  });
}
$("recovery-purge-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (purgeTarget) changeRecovery(purgeTarget, "purge");
});
$("library-search").addEventListener("input", renderLibraryList);

export { bookshelf, renderDashboard };
