// Regional startup directory: search, filters, and the add/correct form.
document.addEventListener("DOMContentLoaded", function() {
  const API_URL = "https://market.firstcityfoundry.com/marketing/api/index-submissions";
  const PAGE_SIZE = 60;
  const STATUS_LABELS = { active: "Active", exited: "Exited", defunct: "Closed" };
  const TYPE_LABELS = { startup: "Startup", growth: "Growth company", local: "Local business", unclassified: "Not yet classified" };
  const loadedAt = Date.now();

  const filters = document.getElementById("directory-filters");
  const list = document.getElementById("directory-list");
  const count = document.getElementById("directory-count");
  const more = document.getElementById("directory-more");
  if (!filters || !list) return;

  const regionLabels = {};
  filters.elements.region.querySelectorAll("option").forEach(option => {
    regionLabels[option.value] = option.textContent;
  });

  let companies = [];
  let matches = [];
  let shown = 0;

  // Company data is third-party text, so build nodes rather than HTML strings.
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function link(href, text, className) {
    const node = el("a", className, text);
    if (/^https?:\/\//i.test(href)) node.href = href;
    node.target = "_blank";
    node.rel = "noopener noreferrer";
    return node;
  }

  function card(company) {
    const item = el("li", "foundry-page-card flex flex-col p-5");
    const title = el("h3", "font-display text-lg font-bold text-ink");
    // Closed companies' domains are often resold, so don't link to them.
    if (company.url && company.status !== "defunct") {
      title.append(link(company.url, company.name, "hover:text-coral-600"));
    } else {
      title.textContent = company.name;
    }
    item.append(title);

    const place = company.city ? `${company.city}, ${company.state}` : regionLabels[company.region] || "";
    const facts = [TYPE_LABELS[company.label] || STATUS_LABELS[company.status], place, company.category, company.founded && `Founded ${company.founded}`];
    item.append(el("p", "mt-1 text-xs font-semibold text-slatebrand", facts.filter(Boolean).join(" · ")));
    if (company.description) item.append(el("p", "mt-3 text-sm leading-6 text-slatebrand", company.description));
    if (company.note) {
      const note = company.note.charAt(0).toUpperCase() + company.note.slice(1);
      item.append(el("p", "mt-3 text-sm leading-6 text-slatebrand", note));
    }
    if (company.evidence) {
      const source = el("p", "mt-auto pt-3 text-xs");
      source.append(link(company.evidence, "Source", "foundry-page-link"));
      item.append(source);
    }
    return item;
  }

  function showMore() {
    const next = matches.slice(shown, shown + PAGE_SIZE);
    list.append(...next.map(card));
    shown += next.length;
    // .btn-ghost sets display, which overrides the hidden attribute.
    more.style.display = shown >= matches.length ? "none" : "";
  }

  function applyFilters() {
    const query = filters.elements.q.value.trim().toLowerCase();
    const status = filters.elements.status.value;
    const label = filters.elements.label.value;
    const region = filters.elements.region.value;
    const category = filters.elements.category.value;
    const fits = (value, wanted) => !wanted || (wanted === "unknown" ? !value : value === wanted);

    const candidates = companies.filter(company =>
      (!status || company.status === status) &&
      (!label || company.label === label) &&
      (!query || company.searchText.includes(query))
    );
    matches = candidates.filter(company => fits(company.region, region) && fits(company.category, category));
    // Most imported entries have no region or category, so say what the filter can't see.
    const unrecorded = (region && region !== "unknown") || (category && category !== "unknown")
      ? candidates.filter(company => !company.region || !company.category).length
      : 0;
    list.replaceChildren();
    shown = 0;
    showMore();
    count.textContent = matches.length
      ? `${matches.length.toLocaleString()} ${matches.length === 1 ? "company" : "companies"}`
      : "No companies match. Try another status or a shorter search.";
    document.dispatchEvent(new CustomEvent("directory:filter", { detail: matches }));
    if (unrecorded) {
      count.textContent += `${matches.length ? "." : ""} ${unrecorded.toLocaleString()} more have no region or category recorded yet.`;
    }
  }

  function showStats(data) {
    const stats = [
      ["Startups", data.labels.startup],
      ["Growth companies", data.labels.growth],
      ["Local businesses", data.labels.local],
      ["Not yet classified", data.labels.unclassified],
      ["Exited", data.counts.exited],
      ["Closed", data.counts.defunct]
    ];
    document.getElementById("directory-stats").append(...stats.map(([label, value]) => {
      const group = el("div");
      group.append(
        el("dt", "text-sm text-white/70", label),
        el("dd", "font-display mt-1 text-3xl font-bold", Number(value || 0).toLocaleString())
      );
      return group;
    }));
  }

  fetch("../data/startups.json")
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(data => {
      companies = data.companies;
      companies.forEach(company => {
        company.searchText = [company.name, company.city, company.description, company.note]
          .filter(Boolean).join(" ").toLowerCase();
      });
      showStats(data);
      applyFilters();
    })
    .catch(error => {
      console.error("Startup directory failed to load:", error);
      count.textContent = "The directory didn't load. Refresh the page to try again.";
    });

  const viewButtons = document.querySelectorAll("[data-view]");
  function showView(view) {
    viewButtons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.view === view)));
    document.querySelectorAll("[data-panel]").forEach(panel => { panel.hidden = panel.dataset.panel !== view; });
    // Connections have their own controls; the directory filters don't apply there.
    filters.style.display = view === "connections" ? "none" : "";
    count.style.display = view === "connections" ? "none" : "";
    document.dispatchEvent(new CustomEvent("directory:view", { detail: view }));
  }
  viewButtons.forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));

  filters.addEventListener("input", applyFilters);
  filters.addEventListener("submit", event => event.preventDefault());
  more.addEventListener("click", showMore);

  const form = document.getElementById("company-form");
  const message = document.getElementById("company-form-message");

  function showMessage(text, type) {
    message.replaceChildren(el("div", `alert-${type}`, text));
  }

  form.addEventListener("submit", async function(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const trap = data.fax_number;
    delete data.fax_number;
    const thanks = "Thank you. We'll check the details before updating the directory.";
    // Bots fill the hidden field; let them think it worked.
    if (trap) {
      form.reset();
      showMessage(thanks, "success");
      return;
    }

    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          source: "first_city_foundry_directory",
          submitted_page: window.location.pathname,
          reporting: {
            referrer: document.referrer,
            utm: {
              source: params.get("utm_source") || "",
              medium: params.get("utm_medium") || "",
              campaign: params.get("utm_campaign") || ""
            },
            timing: { ms_since_page_load: Date.now() - loadedAt }
          }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      form.reset();
      showMessage(thanks, "success");
    } catch (error) {
      console.error("Directory submission failed:", error);
      showMessage("That didn't send. Your answers are still here, so please try again in a moment.", "error");
    } finally {
      button.disabled = false;
    }
  });
});
