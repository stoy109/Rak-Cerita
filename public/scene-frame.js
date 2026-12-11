(() => {
  const htmlTags = new Set("main section article aside header footer div figure figcaption blockquote span story-beat".split(" "));
  const svgTags = new Set("svg g path circle ellipse polygon polyline rect line defs linearGradient radialGradient stop clipPath".split(" "));
  const svgAttributes = new Set("viewBox width height preserveAspectRatio d x y cx cy r rx ry x1 y1 x2 y2 points fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-opacity opacity transform offset stop-color stop-opacity gradientUnits gradientTransform clip-path".split(" "));
  const motionAttributes = new Set("data-reveal data-from-x data-from-y data-from-opacity data-duration data-delay data-ease data-stagger".split(" "));
  const svgNamespace = "http://www.w3.org/2000/svg";

  function copyLayout(source, target) {
    for (const element of source.children) {
      const tag = element.localName;
      const svg = element.namespaceURI === svgNamespace;
      if (!(svg ? svgTags : htmlTags).has(tag)) continue;
      const copy = svg ? document.createElementNS(svgNamespace, tag) : document.createElement(tag);
      for (const { name, value } of element.attributes) {
        if (name === "class" || name === "id" || name === "style" || motionAttributes.has(name) ||
            (tag === "story-beat" && name === "index") || (svg && svgAttributes.has(name))) copy.setAttribute(name, value);
      }
      if (tag === "svg") copy.setAttribute("aria-hidden", "true");
      copyLayout(element, copy);
      target.append(copy);
    }
  }

  function animateReveals(layout) {
    if (!window.gsap || !window.IntersectionObserver) return;
    const number = (value, fallback, lower, upper) => Number.isFinite(Number(value))
      ? Math.max(lower, Math.min(upper, Number(value))) : fallback;
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      const tweens = new Set();
      // IntersectionObserver includes clipping by the outer scroll viewport.
      const observer = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(target);
          const data = target.dataset;
          const stagger = number(data.stagger, 0, 0, .4);
          const elements = stagger && target.children.length ? [...target.children] : target;
          const tween = gsap.from(elements, {
            x: number(data.fromX, 0, -160, 160), y: number(data.fromY, 24, -160, 160),
            opacity: number(data.fromOpacity, .55, 0, 1), duration: number(data.duration, .65, .1, 3),
            delay: number(data.delay, 0, 0, 2), stagger,
            ease: /^(?:none|(?:power[1-4]|sine|expo|circ)\.(?:inOut|in|out))$/.test(data.ease) ? data.ease : "power2.out",
            onComplete: () => tweens.delete(tween)
          });
          tweens.add(tween);
        }
      });
      layout.querySelectorAll("[data-reveal]").forEach(element => observer.observe(element));
      return () => {
        observer.disconnect();
        for (const tween of tweens) tween.revert();
      };
    });
  }

  function loadReveals(layout) {
    if (!layout.querySelector("[data-reveal]") || !window.IntersectionObserver ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const script = document.createElement("script");
    script.src = "/vendor/gsap.js";
    script.addEventListener("load", () => animateReveals(layout), { once: true });
    document.head.append(script);
  }

  function highlightPhrase(slot, { phrase, className }) {
    if (slot.textContent.indexOf(phrase) !== slot.textContent.lastIndexOf(phrase)) return;
    const walker = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const start = text.data.indexOf(phrase);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + phrase.length);
      const span = document.createElement("span");
      span.className = className;
      range.surroundContents(span);
      break;
    }
  }

  function start(event) {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== "scene-design" || !event.ports[0]) return;
    removeEventListener("message", start);
    const port = event.ports[0];
    const { design, beats, palette, viewport, language } = event.data;
    const layout = document.querySelector("main");
    const template = document.createElement("template");
    template.innerHTML = design.html;
    const tree = document.createDocumentFragment();
    copyLayout(template.content, tree);
    const slots = [...tree.querySelectorAll("story-beat")];
    if (slots.length !== beats.length || slots.some((slot, index) => slot.getAttribute("index") !== String(index) || slot.childElementCount)) {
      port.postMessage({ type: "invalid" });
      return;
    }
    for (const [index, slot] of slots.entries()) {
      const beat = beats[index];
      slot.dataset.kind = beat.kind;
      if (beat.direction) slot.dataset.direction = beat.direction;
      // This markup was assembled from canonical beats with DOM APIs in the reader.
      template.innerHTML = beat.markup;
      slot.append(template.content);
    }
    for (const item of design.highlights ?? []) highlightPhrase(slots[item.beat], item);

    const root = document.documentElement;
    root.lang = language === "en" || language === "id" ? language : "";
    for (const [name, value] of Object.entries(palette)) root.style.setProperty(name, value);
    const sizeViewport = height => root.style.setProperty("--scene-vh", height / 100 + "px");
    sizeViewport(viewport);
    port.onmessage = ({ data }) => {
      if (data.type === "viewport") sizeViewport(data.height);
    };
    if (design.fonts?.length) {
      const css = new URL("https://fonts.googleapis.com/css2");
      for (const family of new Set(design.fonts)) css.searchParams.append("family", family);
      css.searchParams.set("display", "swap");
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = css.href;
      // External fonts must not delay the first layout measurement.
      link.media = "print";
      link.addEventListener("load", () => { link.media = "all"; }, { once: true });
      link.crossOrigin = "anonymous";
      document.head.append(link);
    }
    const style = document.createElement("style");
    style.textContent = design.css;
    const reduceMotion = document.createElement("style");
    reduceMotion.textContent = "@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; } }";
    document.head.append(style, reduceMotion);
    layout.replaceChildren(tree);
    const reportHeight = () => port.postMessage({ type: "height", height: Math.ceil(layout.getBoundingClientRect().height) });
    reportHeight();
    new ResizeObserver(reportHeight).observe(layout);
    loadReveals(layout);
  }

  addEventListener("message", start);
})();
