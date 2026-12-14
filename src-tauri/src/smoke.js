// Only evaluated when the isolated desktop smoke test is requested.
(async () => {
  const waitFor = async predicate => {
    for (let i = 0; i < 150; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("Desktop test timed out");
  };
  const get = id => document.getElementById(id);
  await waitFor(() => document.querySelector("#shelf-books a"));
  get("shelf-open").click();
  await waitFor(() => get("book-preview").open && !get("book-preview").hasAttribute("data-animating"));
  get("book-read").click();
  await waitFor(() => !get("reader").hidden && get("scene-title").textContent && !get("book-preview").open);
  document.title = "PANGGUNG_SMOKE_OK";
})().catch(() => { document.title = "PANGGUNG_SMOKE_FAILED"; });
