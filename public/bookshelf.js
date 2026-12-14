import { PerspectiveCamera, Scene } from "three";
import { CSS3DObject, CSS3DRenderer } from "three/addons/renderers/CSS3DRenderer.js";

const palettes = [
  ["#2a292b", "#ece6dc", "#bdb1a1"],
  ["#50504a", "#faf5e8", "#c3b790"],
  ["#37464a", "#f0f6f4", "#a7c1c7"],
  ["#49393b", "#f7ede8", "#ccb0ad"]
];
const peronDescription = "Satu menit setelah tengah malam, peron yang tak tercatat muncul di Jakarta. Untuk naik, kau harus membawa sesuatu yang rela kau lupakan.";
const radians = degrees => degrees * Math.PI / 180;
const byId = id => document.getElementById(id);

function coverFor(story, t) {
  const hash = Array.from(story.id).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
  const peron = story.id === "peron-nol";
  const colorIndex = ((hash ^ (hash >>> 16)) >>> 0) % (palettes.length - 1);
  const [color, ink, mark] = palettes[peron ? 0 : 1 + colorIndex];
  const cover = document.createElement("span");
  cover.className = "tome-cover";
  if (peron) cover.classList.add("peron");
  cover.style.setProperty("--cover-color", color);
  cover.style.setProperty("--cover-ink", ink);
  cover.style.setProperty("--cover-mark", mark);
  cover.setAttribute("aria-hidden", "true");

  const title = document.createElement("span");
  const words = story.title.trim().toLocaleUpperCase("id").split(/\s+/);
  title.className = "tome-title";
  title.textContent = words.length === 2 ? words.join("\n") : words.join(" ");
  if (title.textContent.length > 14) title.style.setProperty("--cover-type", title.textContent.length > 40 ? "11cqi" : "16cqi");

  const lines = document.createElement("span");
  lines.className = "tome-lines";
  for (let i = 0; i < 12; i++) {
    const line = document.createElement("i");
    line.style.height = i % 3 === 0 ? "53%" : "32%";
    line.style.marginTop = (peron ? 27 - i * 2.45 : 12 + (i * (hash % 7 + 1)) % 21) + "%";
    line.style.opacity = i % 3 === 0 ? ".85" : ".39";
    lines.append(line);
  }
  const imprint = document.createElement("span");
  imprint.className = "tome-mark";
  imprint.textContent = peron ? "00:01" : story.turn > 0 ? t("GILIRAN {0}", story.turn) : "";
  cover.append(title, lines, imprint);
  return { cover, color };
}

function previewText(story, t) {
  if (story.id === "peron-nol") return t(peronDescription);
  const text = story.lastBeat?.trim() || story.sceneTitle?.trim() || t("Buka cerita untuk membaca adegannya.");
  if (text.length <= 190) return text;
  return text.slice(0, 190).replace(/\s+\S*$/u, "").trimEnd() + "…";
}

export function createBookshelf({ storyHref, loadStory, showStory, deleteStory, storyDeleted, t }) {
  const root = byId("bookshelf");
  const stage = byId("shelf-books");
  const preview = byId("book-preview");
  const panel = preview.querySelector(".preview-content");
  const spread = byId("book-spread");
  const jacket = byId("book-jacket");
  const open = byId("shelf-open");
  const read = byId("book-read");
  const close = byId("book-close");
  const status = byId("book-status");
  const remove = byId("book-delete");
  const confirmation = byId("book-delete-dialog");
  const deleteStatus = byId("book-delete-status");
  const deleteCancel = byId("book-delete-cancel");
  const deleteConfirm = byId("book-delete-confirm");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const compact = window.matchMedia("(max-width: 640px)");
  const scene = new Scene();
  const camera = new PerspectiveCamera(36, 1, 1, 3500);
  const renderer = new CSS3DRenderer();
  stage.append(renderer.domElement);

  let books = [];
  let active = 0;
  let lastStory;
  let travel;
  let opening;
  let entering;
  let origin;
  let request = 0;
  let closing = false;

  function syncSelection() {
    const current = books[active];
    byId("shelf-title").textContent = current?.story.title ?? "";
    byId("shelf-position").textContent = !current ? "" : books.length === 1 ? t("1 buku") : t("{0} / {1} buku", active + 1, books.length);
    byId("shelf-hint").hidden = books.length < 2;
    byId("shelf-controls").hidden = books.length < 2;
    for (const [index, { anchor }] of books.entries()) {
      anchor.tabIndex = index === active ? 0 : -1;
      if (index === active) anchor.setAttribute("aria-current", "true");
      else anchor.removeAttribute("aria-current");
    }
  }

  function place(animate = false) {
    if (root.hidden || !stage.clientWidth) return;
    const { clientWidth: w, clientHeight: h } = stage;
    const distance = compact.matches ? 550 : 1130;
    const scale = Math.min(compact.matches ? w * .37 / 218 : w / 710, 1);
    const spacing = compact.matches ? w * .28 : Math.min(w * .313, 376);
    camera.position.z = distance;
    camera.aspect = w / h;
    camera.fov = 2 * Math.atan(h / (2 * distance)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);

    const paint = () => renderer.render(scene, camera);
    travel?.kill();
    travel = animate && !motion.matches && window.gsap
      ? window.gsap.timeline({ defaults: { duration: .28, ease: "power2.inOut" }, onUpdate: paint }) : undefined;
    for (const [index, { object, anchor }] of books.entries()) {
      let slot = (index - active + books.length) % books.length;
      if (slot > books.length / 2) slot -= books.length;
      object.visible = Math.abs(slot) <= 1;
      const position = { x: slot * spacing, y: (compact.matches ? 3 : -3) - Math.abs(slot) * 34, z: slot ? -42 : compact.matches ? 28 : 77 };
      const rotation = { x: radians(-8), y: radians(slot ? slot * 23 : 11), z: radians(slot ? slot * -7 : 5) };
      object.scale.setScalar(scale);
      if (travel && object.visible && anchor.style.display !== "none") {
        travel.to(object.position, position, 0).to(object.rotation, rotation, 0);
      } else {
        object.position.set(position.x, position.y, position.z);
        object.rotation.set(rotation.x, rotation.y, rotation.z);
      }
    }
    paint();
  }

  function select(index, { animate = true, focus = false } = {}) {
    if (!books.length || preview.open) return;
    active = (index + books.length) % books.length;
    lastStory = books[active].story.id;
    syncSelection();
    place(animate);
    if (focus) books[active].anchor.focus({ preventScroll: true });
  }

  const isPlainClick = event => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  let ignoreClickUntil = 0;

  function setStories(stories, preferred) {
    root.hidden = !stories.length;
    if (preview.open) reset();
    travel?.kill();
    scene.clear();
    books = stories.map((story, index) => {
      const anchor = document.createElement("a");
      const { cover, color } = coverFor(story, t);
      anchor.className = "shelf-tome";
      anchor.href = storyHref(story.id);
      anchor.setAttribute("aria-label", t("Buka buku {0}", story.title));
      anchor.setAttribute("aria-haspopup", "dialog");
      anchor.style.setProperty("--cover-color", color);
      anchor.append(cover);
      anchor.addEventListener("click", event => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        if (event.detail && performance.now() < ignoreClickUntil) return;
        const animate = index !== active && event.detail > 0;
        select(index, { animate, focus: true });
        if (animate && travel) travel.eventCallback("onComplete", showPreview);
        else showPreview();
      });
      const object = new CSS3DObject(anchor);
      scene.add(object);
      return { story, object, anchor };
    });
    const initial = stories.findIndex(story => story.id === (lastStory ?? preferred));
    select(initial < 0 ? Math.max(0, Math.min(active, stories.length - 1)) : initial, { animate: false });
  }

  function showPreview() {
    if (preview.open || !books[active]) return;
    const { story, anchor } = books[active];
    const thumbnail = anchor.getBoundingClientRect();
    const description = previewText(story, t);
    byId("book-title").textContent = story.title;
    const chips = [story.turn == null ? "" : t("Giliran {0}",story.turn),
      story.rating && t({pg13:"PG-13",dewasa:"Dewasa","semua-umur":"Semua umur"}[story.rating]),
      story.pacing && t({seimbang:"Seimbang","slow-burn":"Slow burn","sat-set":"Sat-set"}[story.pacing])];
    byId("book-meta").replaceChildren(...chips.filter(Boolean).map(text=>{
      const chip=document.createElement("span");
      chip.className="chip";
      chip.textContent=text;
      return chip;
    }));
    byId("book-context").textContent = story.id === "peron-nol" ? t("Horor urban") : story.location || "";
    byId("book-description").textContent = description;
    byId("book-description-mobile").textContent = description;
    byId("book-cover-inset").replaceChildren(coverFor(story, t).cover);
    jacket.replaceChildren(coverFor(story, t).cover);
    read.href = storyHref(story.id);
    status.textContent = "";
    origin = anchor;
    preview.showModal();
    preview.scrollTop = 0;
    if (motion.matches || !window.gsap) return;

    const gsap = window.gsap;
    const target = jacket.getBoundingClientRect();
    const dx = (thumbnail.left + thumbnail.width / 2) - (target.left + target.width / 2);
    const dy = (thumbnail.top + thumbnail.height / 2) - (target.top + target.height / 2);
    const scale = thumbnail.height / target.height;
    const inside = spread.querySelector(".book-left");
    const page = spread.querySelector(".book-right");
    const surroundings = preview.querySelectorAll(".preview-header,.preview-shadow,.book-actions,.book-description-mobile");
    preview.dataset.animating = "";
    origin.classList.add("preview-origin");
    opening = gsap.timeline({
      onComplete: () => delete preview.dataset.animating,
      onReverseComplete: () => preview.close()
    });
    opening
      .fromTo(panel, { "--preview-wash": "0%" }, { "--preview-wash": "100%", duration: .48 }, 0)
      .fromTo(spread, {
        x: dx, y: dy, scaleX: thumbnail.width / target.width, scaleY: scale,
        rotation: -4, transformOrigin: "75% 50%"
      }, { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, duration: .56, ease: "power3.out" }, 0)
      // The jacket and its inside face rotate around the same spine.
      .fromTo(jacket, { autoAlpha: 1, rotationY: 0 },
        { rotationY: -188, duration: .58, ease: "power2.inOut" }, .16)
      .fromTo(inside, { rotationY: 180 },
        { rotationY: -8, duration: .58, ease: "power2.inOut" }, .16)
      .fromTo(page, { opacity: 0, rotationY: 0 },
        { opacity: 1, rotationY: 7, duration: .32, ease: "power2.out" }, .18)
      .fromTo(surroundings, { opacity: 0 }, { opacity: 1, duration: .31 }, .37)
      .set(jacket, { autoAlpha: 0 }, .74);
  }

  function closePreview() {
    if (closing || !preview.open) return;
    closing = true;
    request++;
    if (entering) {
      entering.kill();
      window.gsap?.set(panel, { opacity: 1 });
      window.gsap?.set(spread, { x: 0, y: 0, scale: 1, transformOrigin: "75% 50%" });
      entering = undefined;
    }
    if (opening?.progress() > 0 && !motion.matches) {
      preview.scrollTop = 0;
      preview.dataset.animating = "";
      opening.timeScale(1.35).reverse();
    } else preview.close();
  }

  preview.addEventListener("close", () => {
    request++;
    opening?.kill();
    entering?.kill();
    opening = entering = undefined;
    closing = false;
    delete preview.dataset.animating;
    origin?.classList.remove("preview-origin");
    origin = undefined;
    const pieces = [panel, spread, jacket, ...preview.querySelectorAll(".book-left,.book-right,.preview-header,.preview-shadow,.book-actions,.book-description-mobile")];
    window.gsap?.set(pieces, { clearProps: "all" });
    panel.style.removeProperty("--preview-wash");
    read.removeAttribute("aria-busy");
    remove.disabled = false;
    status.textContent = "";
  });
  close.addEventListener("click", closePreview);
  preview.addEventListener("cancel", event => {
    event.preventDefault();
    closePreview();
  });

  read.addEventListener("click", async event => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    if (closing || read.hasAttribute("aria-busy")) return;
    const id = books[active].story.id;
    const token = ++request;
    read.setAttribute("aria-busy", "true");
    remove.disabled = true;
    status.textContent = "";
    try {
      const story = await loadStory(id);
      if (token !== request || !preview.open || closing) return;
      const finish = () => {
        preview.close();
        showStory(story);
      };
      if (motion.matches) finish();
      else if (document.startViewTransition) {
        opening?.progress(1).pause();
        const page = spread.querySelector(".book-right").getBoundingClientRect();
        const root = document.documentElement;
        // Keep the starting frame on screen even if the reader scrolled past the book.
        const x = Math.min(innerWidth - 1, Math.max(0, page.left));
        const y = Math.min(innerHeight - 1, Math.max(0, page.top));
        const right = innerWidth - x;
        const bottom = Math.max(0, innerHeight - Math.max(y + 1, page.bottom));
        root.style.setProperty("--page-frame", `inset(${y}px ${right}px ${bottom}px ${x}px)`);
        root.classList.add("entering-story");
        try {
          const transition = document.startViewTransition(() => {
            if (token === request && preview.open && !closing) finish();
          });
          await transition.finished;
        } finally {
          root.classList.remove("entering-story");
          root.style.removeProperty("--page-frame");
        }
      }
      else if (!window.gsap) finish();
      else {
        opening?.progress(1).pause();
        preview.dataset.animating = "";
        const bounds = spread.getBoundingClientRect();
        const zoom = Math.max(preview.clientWidth / bounds.width, preview.clientHeight / bounds.height) * 1.12;
        entering = window.gsap.timeline({ onComplete: finish })
          .to(spread, { scale: zoom, transformOrigin: "68% 50%", duration: .56, ease: "power3.inOut" }, 0)
          .to(panel, { opacity: 0, duration: .26 }, .30)
          .to(preview.querySelectorAll(".preview-header,.book-actions,.book-description-mobile"), { opacity: 0, duration: .18 }, 0);
      }
    } catch (error) {
      if (token !== request) return;
      read.removeAttribute("aria-busy");
      remove.disabled = false;
      status.textContent = error.message;
    }
  });

  remove.addEventListener("click", () => {
    if (closing || !preview.open) return;
    byId("book-delete-name").textContent = books[active].story.title;
    deleteStatus.textContent = "";
    confirmation.showModal();
  });
  deleteCancel.addEventListener("click", () => confirmation.close());
  confirmation.addEventListener("cancel", event => {
    if (deleteConfirm.disabled) event.preventDefault();
  });
  byId("book-delete-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (deleteConfirm.disabled || !confirmation.open) return;
    const story = books[active].story;
    deleteConfirm.disabled = deleteCancel.disabled = true;
    deleteStatus.dataset.error = "false";
    deleteStatus.textContent = t("Menghapus dari rak…");
    try {
      await deleteStory(story.id);
    } catch (error) {
      deleteStatus.dataset.error = "true";
      deleteStatus.textContent = error.message;
      return;
    } finally {
      deleteConfirm.disabled = deleteCancel.disabled = false;
    }
    confirmation.close();
    reset();
    await storyDeleted(story);
  });

  function reset() {
    if (confirmation.open) confirmation.close();
    if (preview.open) {
      request++;
      opening?.pause();
      entering?.pause();
      preview.close();
    }
  }
  open.addEventListener("click", showPreview);
  byId("shelf-prev").addEventListener("click", () => select(active - 1));
  byId("shelf-next").addEventListener("click", () => select(active + 1));
  root.addEventListener("keydown", event => {
    if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || books.length < 2) return;
    event.preventDefault();
    select(active + (event.key === "ArrowRight" ? 1 : -1), { animate: false, focus: true });
  });

  let wheel = 0;
  let lastWheel = 0;
  let stepped = false;
  stage.addEventListener("wheel", event => {
    if (books.length < 2 || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const now = performance.now();
    if (now - lastWheel > 150) {
      wheel = 0;
      stepped = false;
    }
    lastWheel = now;
    if (stepped) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    wheel += delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1);
    if (Math.abs(wheel) >= 28) {
      select(active + Math.sign(wheel));
      stepped = true;
    }
  }, { passive: false });

  let pointer;
  stage.addEventListener("pointerdown", event => {
    if (books.length < 2 || !event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  stage.addEventListener("pointerup", event => {
    if (event.pointerId !== pointer?.id) return;
    const x = event.clientX - pointer.x;
    const y = event.clientY - pointer.y;
    pointer = undefined;
    if (Math.abs(x) > 35 && Math.abs(x) > Math.abs(y)) {
      ignoreClickUntil = performance.now() + 350;
      select(active - Math.sign(x));
    }
  });
  stage.addEventListener("pointercancel", () => { pointer = undefined; });
  new ResizeObserver(() => place()).observe(stage);
  motion.addEventListener("change", () => place());

  return { setStories, reset };
}
