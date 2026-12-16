// Regional map and connections view for the startup directory.
document.addEventListener("DOMContentLoaded", function() {
  const SVG = "http://www.w3.org/2000/svg";
  const KINDS = {
    origin: { label: "Origins", color: "var(--kind-origin)" },
    investor: { label: "Investors and programs", color: "var(--kind-investor)" },
    acquirer: { label: "Acquirers", color: "var(--kind-acquirer)" }
  };
  const LINK_LABELS = {
    spinout: "Spun out",
    incubated: "Incubated",
    "founded-by-alumni": "Founded by former staff",
    invested: "Invested",
    accelerated: "Took part in program",
    award: "Award",
    acquired: "Acquired"
  };

  // Names come from third-party data, so text is always set with textContent.
  function html(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svg(tag, attributes, parent) {
    const node = document.createElementNS(SVG, tag);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    if (parent) parent.append(node);
    return node;
  }

  function external(url, text) {
    const node = html("a", "foundry-page-link", text);
    if (/^https?:\/\//i.test(url)) node.href = url;
    node.target = "_blank";
    node.rel = "noopener noreferrer";
    return node;
  }

  function activate(node, label, action) {
    node.setAttribute("tabindex", "0");
    node.setAttribute("role", "button");
    node.setAttribute("aria-label", label);
    node.addEventListener("click", action);
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        action();
      }
    });
  }

  function plural(number, one, many) {
    return `${number.toLocaleString()} ${number === 1 ? one : many}`;
  }

  // A ranked list doubles as the table view for each picture.
  function ranking(rows, color, onSelect) {
    const list = html("ul");
    const top = Math.max(...rows.map(row => row.count));
    rows.forEach(row => {
      const button = html("button", "viz-row");
      button.type = "button";
      const bar = html("span", "viz-bar");
      bar.style.width = `${Math.max(4, (row.count / top) * 72)}px`;
      bar.style.background = row.color || color;
      button.append(html("span", "viz-name", row.name), bar, html("span", "viz-value", row.count));
      button.addEventListener("click", () => onSelect(row));
      const item = html("li");
      item.append(button);
      list.append(item);
    });
    return list;
  }

  function backButton(text, action) {
    const button = html("button", "viz-back", `← ${text}`);
    button.type = "button";
    button.addEventListener("click", action);
    return button;
  }

  function load(url) {
    return fetch(url).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    });
  }

  function loadFailed(container) {
    return error => {
      console.error("Startup view failed to load:", error);
      container.replaceChildren(html("p", "", "This view didn't load. Refresh the page to try again."));
    };
  }

  /* ── Regional map ─────────────────────────────────────────── */

  const mapSvg = document.getElementById("region-map");
  const mapDetail = document.getElementById("map-detail");
  let geography = null;
  let companies = [];
  let zoom = "region";
  let selectedCity = null;

  function viewBox() {
    if (zoom === "region") return [0, 0, geography.width, geography.height];
    const [x, y] = geography.cities["Portland, OR"];
    const width = 100;
    return [x - width * 0.52, y - width * 0.42, width, width * geography.height / geography.width];
  }

  function drawMap() {
    if (!geography) return;
    const box = viewBox();
    // Sizes below are in screen-like units; unit converts them to map units.
    const unit = box[2] / Math.max(320, mapSvg.clientWidth || 700);
    mapSvg.setAttribute("viewBox", box.join(" "));
    mapSvg.replaceChildren();
    geography.states.forEach(state => svg("path", { d: state.path, class: "map-state", "stroke-width": unit }, mapSvg));
    svg("path", { d: geography.counties, class: "map-county", "stroke-width": unit * 0.7 }, mapSvg);

    const groups = new Map();
    companies.filter(company => company.city).forEach(company => {
      const key = `${company.city}, ${company.state}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(company);
    });
    const cities = Array.from(groups, ([name, members]) => ({ name, members, count: members.length }))
      .filter(city => geography.cities[city.name])
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    // Labels must avoid every circle, so reserve those areas before placing any text.
    // Circles shrink on small screens so Portland doesn't hide its neighbors.
    const growth = 3 * Math.min(1, Math.max(0.5, mapSvg.clientWidth / 650));
    const radiusOf = city => Math.max(4, Math.sqrt(city.count) * growth) * unit;
    const placed = cities.map(city => {
      const [x, y] = geography.cities[city.name];
      const radius = radiusOf(city);
      return { x0: x - radius, x1: x + radius, y0: y - radius, y1: y + radius };
    });
    const labels = [];
    cities.forEach(city => {
      const [x, y] = geography.cities[city.name];
      const radius = radiusOf(city);
      const group = svg("g", { class: "map-city" + (city.name === selectedCity ? " is-selected" : "") }, mapSvg);
      svg("circle", { cx: x, cy: y, r: Math.max(radius, 12 * unit), fill: "transparent" }, group);
      svg("circle", { cx: x, cy: y, r: radius, class: "mark", "stroke-width": 1.5 * unit }, group);
      svg("title", {}, group).textContent = `${city.name}: ${plural(city.count, "company", "companies")}`;
      activate(group, `${city.name}, ${plural(city.count, "company", "companies")}`, () => {
        selectedCity = city.name;
        drawMap();
      });

      // Label the biggest cities first and skip any label that would collide.
      const size = 12 * unit;
      const text = city.name.split(",")[0];
      const width = text.length * size * 0.6;
      const inView = x > box[0] && x < box[0] + box[2] && y > box[1] && y < box[1] + box[3];
      const right = { x0: x + radius + 4 * unit, x1: x + radius + 4 * unit + width, y0: y - size * 0.7, y1: y + size * 0.7, anchor: "start" };
      const left = { x0: x - radius - 4 * unit - width, x1: x - radius - 4 * unit, y0: right.y0, y1: right.y1, anchor: "end" };
      const spot = inView && [right, left].find(option =>
        option.x0 > box[0] && option.x1 < box[0] + box[2] &&
        !placed.some(other => option.x0 < other.x1 && option.x1 > other.x0 && option.y0 < other.y1 && option.y1 > other.y0));
      if (spot) {
        placed.push(spot);
        labels.push({ text, size, x: spot.anchor === "start" ? spot.x0 : spot.x1, y: y + size * 0.35, anchor: spot.anchor });
      }
    });
    labels.forEach(label => {
      svg("text", { x: label.x, y: label.y, "font-size": label.size, "text-anchor": label.anchor, "stroke-width": 3 * unit }, mapSvg)
        .textContent = label.text;
    });

    const city = cities.find(item => item.name === selectedCity);
    mapDetail.replaceChildren();
    if (city) {
      mapDetail.append(
        backButton("All cities", () => { selectedCity = null; drawMap(); }),
        html("h3", "font-display text-ink", city.name),
        html("p", "", plural(city.count, "company", "companies"))
      );
      const list = html("ul");
      city.members.forEach(company => {
        const item = html("li");
        if (company.url && company.status !== "defunct") item.append(external(company.url, company.name));
        else item.append(html("span", "", company.name));
        if (company.description) item.append(html("small", "", company.description));
        list.append(item);
      });
      mapDetail.append(list);
      return;
    }
    selectedCity = null;
    const located = cities.reduce((sum, item) => sum + item.count, 0);
    mapDetail.append(html("h3", "font-display text-ink", "Companies by city"));
    mapDetail.append(html("p", "", located
      ? `${located.toLocaleString()} of ${plural(companies.length, "matching company has", "matching companies have")} a recorded city.`
      : "No matching company has a recorded city."));
    if (located) {
      mapDetail.append(ranking(cities, "var(--kind-investor)", row => { selectedCity = row.name; drawMap(); }));
    }
  }

  document.querySelectorAll("[data-zoom]").forEach(button => {
    button.addEventListener("click", () => {
      zoom = button.dataset.zoom;
      document.querySelectorAll("[data-zoom]").forEach(other => other.setAttribute("aria-pressed", String(other === button)));
      drawMap();
    });
  });
  document.addEventListener("directory:filter", event => {
    companies = event.detail;
    if (mapSvg.clientWidth) drawMap();
  });

  /* ── Connections ──────────────────────────────────────────── */

  const netSvg = document.getElementById("connection-map");
  const netDetail = document.getElementById("connection-detail");
  const kindBar = document.getElementById("connection-kinds");
  const NET = { width: 900, height: 720, font: 13 };
  let graph = null;
  let kind = "";
  let selected = null;

  // A small fixed-seed force layout, so the picture is the same on every visit.
  function layout(nodes, edges) {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    nodes.forEach(node => {
      node.x = NET.width * (0.2 + 0.6 * random());
      node.y = NET.height * (0.2 + 0.6 * random());
    });
    const steps = 260;
    for (let step = 0; step < steps; step += 1) {
      const heat = 1 - step / steps;
      nodes.forEach(node => {
        node.dx = (NET.width / 2 - node.x) * 0.012;
        node.dy = (NET.height / 2 - node.y) * 0.018;
      });
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i];
          const b = nodes[j];
          const x = a.x - b.x || 0.01;
          const y = a.y - b.y || 0.01;
          const distance = Math.hypot(x, y);
          if (distance > 260) continue;
          const charge = a.org && b.org ? 2600 : a.org || b.org ? 420 : 170;
          const gap = a.radius + b.radius + (a.org && b.org ? 26 : 4);
          const push = charge / (distance * distance) + (distance < gap ? (gap - distance) * 0.35 / distance : 0);
          a.dx += x * push;
          a.dy += y * push;
          b.dx -= x * push;
          b.dy -= y * push;
        }
      }
      edges.forEach(({ a, b }) => {
        const x = b.x - a.x;
        const y = b.y - a.y;
        const distance = Math.hypot(x, y) || 1;
        const pull = (distance - (a.radius + 34)) * 0.09 / distance;
        a.dx += x * pull * 0.25;
        a.dy += y * pull * 0.25;
        b.dx -= x * pull;
        b.dy -= y * pull;
      });
      const limit = 4 + 26 * heat;
      nodes.forEach(node => {
        const length = Math.hypot(node.dx, node.dy) || 1;
        const move = Math.min(length, limit) / length;
        node.x += node.dx * move;
        node.y += node.dy * move;
      });
    }
    // Scale the settled layout to fill the frame; clamping would pile nodes on its edges.
    const margin = 34;
    [["x", NET.width], ["y", NET.height]].forEach(([axis, size]) => {
      const low = Math.min(...nodes.map(node => node[axis]));
      const high = Math.max(...nodes.map(node => node[axis]));
      nodes.forEach(node => {
        node[axis] = margin + (node[axis] - low) / (high - low || 1) * (size - margin * 2);
      });
    });
  }

  function select(node) {
    selected = node;
    drawDetail();
    highlight();
  }

  function drawNetwork() {
    // A phone gets a tall, narrow drawing so the names stay readable.
    const narrow = netSvg.clientWidth < 600;
    Object.assign(NET, narrow ? { width: 420, height: 700, font: 14 } : { width: 900, height: 720, font: 13 });
    const links = graph.links.filter(link => !kind || link.org.kind === kind);
    const nodes = new Map();
    links.forEach(link => {
      [link.org, link.company].forEach(item => {
        if (!nodes.has(item)) nodes.set(item, { item, org: Boolean(item.kind), count: 0, near: new Set() });
      });
      const org = nodes.get(link.org);
      const company = nodes.get(link.company);
      if (!org.near.has(link.company)) org.count += 1;
      org.near.add(link.company);
      company.near.add(link.org);
    });
    // One-off acquirers would bury the hubs, so "All" keeps the ones with several links.
    const shown = Array.from(nodes.values()).filter(node => node.org ? node.count > 1 || kind === "acquirer" : true);
    const orgs = new Set(shown.filter(node => node.org).map(node => node.item));
    const visible = shown.filter(node => node.org || Array.from(node.near).some(org => orgs.has(org)));
    visible.forEach(node => { node.radius = node.org ? 6 + Math.sqrt(node.count) * (narrow ? 1.8 : 2.8) : narrow ? 3 : 4; });
    visible.sort((a, b) => Number(b.org) - Number(a.org) || b.count - a.count || a.item.name.localeCompare(b.item.name));
    const drawn = new Set(visible.map(node => node.item));
    const edges = links.filter(link => drawn.has(link.org)).map(link => ({ a: nodes.get(link.org), b: nodes.get(link.company) }));
    layout(visible, edges);

    netSvg.setAttribute("viewBox", `0 0 ${NET.width} ${NET.height}`);
    netSvg.replaceChildren();
    edges.forEach(edge => {
      edge.node = svg("line", { x1: edge.a.x, y1: edge.a.y, x2: edge.b.x, y2: edge.b.y, class: "link-line" }, netSvg);
    });
    visible.slice().reverse().forEach(node => {
      const group = svg("g", {}, netSvg);
      node.group = group;
      svg("circle", { cx: node.x, cy: node.y, r: Math.max(12, node.radius), fill: "transparent" }, group);
      svg("circle", {
        cx: node.x, cy: node.y, r: node.radius, class: "mark", "stroke-width": 1.5,
        style: `fill: ${node.org ? KINDS[node.item.kind].color : "var(--viz-company)"}; stroke: var(--viz-surface)`
      }, group);
      svg("title", {}, group).textContent = node.item.name;
      activate(group, node.org ? `${node.item.name}, ${plural(node.count, "company", "companies")}` : node.item.name, () => select(node.item));
    });
    // Biggest organizations are labeled first; a name that would overlap one is
    // left to the tooltip and the list, and appears when its circle is selected.
    const placed = [];
    visible.filter(node => node.org).forEach(node => {
      const half = node.item.name.length * NET.font * 0.3;
      const x = Math.min(NET.width - half, Math.max(half, node.x));
      const y = node.y + node.radius + NET.font + 1;
      const box = { x0: x - half, x1: x + half, y0: y - NET.font, y1: y + 4 };
      node.label = svg("text", { x, y, "text-anchor": "middle", "font-size": NET.font, "stroke-width": 4 }, netSvg);
      node.label.textContent = node.item.name;
      node.crowded = placed.some(other => box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0);
      if (!node.crowded) placed.push(box);
    });
    graph.drawn = { visible, edges };
    if (selected && !nodes.has(selected)) selected = null;
    drawDetail();
    highlight();
  }

  function highlight() {
    const { visible, edges } = graph.drawn;
    const keep = node => !selected || node.item === selected || node.near.has(selected);
    const present = visible.some(node => node.item === selected);
    visible.forEach(node => {
      const dim = present && !keep(node);
      node.group.classList.toggle("is-dim", dim);
      node.group.classList.toggle("is-selected", node.item === selected);
      if (node.label) {
        node.label.classList.toggle("is-dim", dim);
        node.label.style.display = node.crowded && !(present && keep(node)) ? "none" : "";
      }
    });
    edges.forEach(edge => {
      edge.node.classList.toggle("is-dim", present && edge.a.item !== selected && edge.b.item !== selected);
    });
  }

  function drawDetail() {
    netDetail.replaceChildren();
    const links = graph.links.filter(link => !kind || link.org.kind === kind);
    if (!selected) {
      const counts = new Map();
      links.forEach(link => {
        if (!counts.has(link.org)) counts.set(link.org, new Set());
        counts.get(link.org).add(link.company);
      });
      const rows = Array.from(counts, ([org, members]) => ({ org, name: org.name, count: members.size, color: KINDS[org.kind].color }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      netDetail.append(
        html("h3", "font-display text-ink", "Most connected"),
        html("p", "", `${plural(rows.length, "organization", "organizations")}, by number of linked companies.`),
        ranking(rows, "", row => select(row.org))
      );
      return;
    }

    const isOrg = Boolean(selected.kind);
    const own = graph.links.filter(link => (isOrg ? link.org : link.company) === selected);
    netDetail.append(backButton("All connections", () => select(null)), html("h3", "font-display text-ink", selected.name));
    const summary = isOrg
      ? [KINDS[selected.kind].label, selected.city, plural(own.length, "link", "links")].filter(Boolean).join(" · ")
      : selected.description || plural(own.length, "link", "links");
    netDetail.append(html("p", "", summary));
    if (selected.url && selected.status !== "defunct") netDetail.append(external(selected.url, "Website"));
    const list = html("ul");
    own.slice().sort((a, b) => a.company.name.localeCompare(b.company.name)).forEach(link => {
      const other = isOrg ? link.company : link.org;
      const item = html("li");
      const button = html("button", "viz-name font-semibold hover:underline", other.name);
      button.type = "button";
      button.addEventListener("click", () => select(other));
      const facts = html("small", "", [LINK_LABELS[link.type], link.year].filter(Boolean).join(", "));
      if (link.evidence) facts.append(" · ", external(link.evidence, "Source"));
      item.append(button, facts);
      list.append(item);
    });
    netDetail.append(list);
  }

  function drawKinds() {
    const options = [["", "All"], ...Object.entries(KINDS)
      .filter(([key]) => graph.links.some(link => link.org.kind === key))
      .map(([key, value]) => [key, value.label])];
    kindBar.replaceChildren(...options.map(([key, label]) => {
      const button = html("button");
      button.type = "button";
      button.setAttribute("aria-pressed", String(key === kind));
      if (key) {
        const swatch = html("span", "viz-swatch");
        swatch.style.background = KINDS[key].color;
        button.append(swatch);
      }
      button.append(label);
      button.addEventListener("click", () => {
        kind = key;
        selected = null;
        drawKinds();
        drawNetwork();
      });
      return button;
    }));
  }

  /* ── Load each view the first time it opens ───────────────── */

  document.addEventListener("directory:view", event => {
    if (event.detail === "map") {
      if (geography) drawMap();
      else load("../data/region-map.json").then(data => { geography = data; drawMap(); }).catch(loadFailed(mapDetail));
    }
    if (event.detail === "connections" && graph) drawNetwork();
    if (event.detail === "connections" && !graph) {
      load("../data/connections.json").then(data => {
        graph = {
          links: data.links.map(link => ({ ...link, org: data.orgs[link.org], company: data.companies[link.company] }))
        };
        drawKinds();
        drawNetwork();
      }).catch(loadFailed(netDetail));
    }
  });

  // Redraw when the available width changes, such as when a phone is rotated.
  let resizeTimer;
  let lastWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      if (geography && mapSvg.clientWidth) drawMap();
      if (graph && netSvg.clientWidth) drawNetwork();
    }, 200);
  });
});
