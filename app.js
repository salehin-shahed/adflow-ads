// AdFlow — ad budget, ROAS & funnel forecaster. Pure vanilla JS, no network calls.
(function () {
  "use strict";
  var DATA = window.ADFLOW_DATA;
  var STORAGE_KEY = "adflow-v1";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) {
    var sign = n < 0 ? "-$" : "$";
    return sign + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 });
  }
  function num(n, digits) {
    return n.toLocaleString("en-US", { maximumFractionDigits: digits == null ? 0 : digits, minimumFractionDigits: digits == null ? 0 : digits });
  }
  function pct(n, digits) { return num(n, digits == null ? 1 : digits) + "%"; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function defaultState() {
    var p = DATA.presets[0];
    return {
      presetId: p.id,
      inputs: JSON.parse(JSON.stringify(p.inputs)),
      targetCustomers: p.targetCustomers,
      campaigns: JSON.parse(JSON.stringify(DATA.seedCampaigns))
    };
  }
  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      var s = JSON.parse(raw);
      if (!s.inputs || !Array.isArray(s.campaigns)) return defaultState();
      return s;
    } catch (e) { return defaultState(); }
  }
  var state = loadState();
  function save() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }
  function preset() {
    for (var i = 0; i < DATA.presets.length; i++) if (DATA.presets[i].id === state.presetId) return DATA.presets[i];
    return DATA.presets[0];
  }

  // ---- Core maths -------------------------------------------------------
  // Funnel: budget -> clicks (budget/CPC) -> impressions (clicks/CTR)
  //         -> leads (clicks x conversion) -> customers (leads x close rate)
  // Money:  LTV revenue = customers x ticket x lifetime purchases
  //         gross profit = LTV revenue x margin - budget
  function calc(inp) {
    var clicks = inp.cpc > 0 ? inp.budget / inp.cpc : 0;
    var impressions = inp.ctr > 0 ? clicks / (inp.ctr / 100) : 0;
    var leads = clicks * (inp.conv / 100);
    var customers = leads * (inp.closeRate / 100);
    var firstRevenue = customers * inp.ticket;
    var ltvRevenue = firstRevenue * inp.lifetimePurchases;
    var grossProfit = ltvRevenue * (inp.margin / 100) - inp.budget;
    var cac = customers > 0 ? inp.budget / customers : Infinity;
    var costPerLead = leads > 0 ? inp.budget / leads : Infinity;
    var ltvGrossPerCustomer = inp.ticket * inp.lifetimePurchases * (inp.margin / 100);
    return {
      clicks: clicks, impressions: impressions, leads: leads, customers: customers,
      firstRevenue: firstRevenue, ltvRevenue: ltvRevenue, grossProfit: grossProfit,
      cac: cac, costPerLead: costPerLead,
      roas: inp.budget > 0 ? ltvRevenue / inp.budget : 0,
      firstRoas: inp.budget > 0 ? firstRevenue / inp.budget : 0,
      breakEvenRoas: inp.margin > 0 ? 100 / inp.margin : Infinity,
      breakEvenCac: ltvGrossPerCustomer,
      ltvToCac: cac > 0 && isFinite(cac) ? ltvGrossPerCustomer / cac : 0,
      breakEvenConv: breakEvenConv(inp)
    };
  }
  function breakEvenConv(inp) {
    // Conversion rate at which gross profit is exactly zero.
    var clicks = inp.cpc > 0 ? inp.budget / inp.cpc : 0;
    var valuePerCustomer = inp.ticket * inp.lifetimePurchases * (inp.margin / 100);
    if (clicks <= 0 || valuePerCustomer <= 0 || inp.closeRate <= 0) return Infinity;
    var customersNeeded = inp.budget / valuePerCustomer;
    var leadsNeeded = customersNeeded / (inp.closeRate / 100);
    return (leadsNeeded / clicks) * 100;
  }
  function healthScore(inp, r) {
    // Transparent 0-100: profitability 40, LTV:CAC 25, page conversion 20, close rate 15.
    var profitShare = r.ltvRevenue > 0 ? r.grossProfit / r.ltvRevenue : -1;
    var profitability = clamp((profitShare + 0.2) / 0.7, 0, 1) * 40;
    var ltvPart = clamp(r.ltvToCac / 5, 0, 1) * 25;
    var convPart = clamp(inp.conv / 15, 0, 1) * 20;
    var closePart = clamp(inp.closeRate / 40, 0, 1) * 15;
    return {
      total: Math.round(profitability + ltvPart + convPart + closePart),
      profitability: profitability, ltvPart: ltvPart, convPart: convPart, closePart: closePart
    };
  }
  function scenario(inp, kind) {
    var copy = JSON.parse(JSON.stringify(inp));
    if (kind === "conservative") { copy.cpc *= 1.2; copy.conv *= 0.8; copy.closeRate *= 0.85; }
    if (kind === "optimistic") { copy.cpc *= 0.85; copy.conv *= 1.25; copy.closeRate = Math.min(100, copy.closeRate * 1.15); }
    return calc(copy);
  }

  // Channel model with diminishing returns: effective spend saturates towards
  // the channel cap, effective = cap x (1 - e^(-spend/cap)).
  function channelCalc(channel, spend, inp) {
    var effective = channel.cap * (1 - Math.exp(-spend / channel.cap));
    var cpc = inp.cpc * channel.cpcFactor;
    var clicks = cpc > 0 ? effective / cpc : 0;
    var leads = clicks * (inp.conv * channel.convFactor / 100);
    var customers = leads * (inp.closeRate / 100);
    var ltvRevenue = customers * inp.ticket * inp.lifetimePurchases;
    return {
      channel: channel, spend: spend, cpc: cpc, clicks: clicks, leads: leads,
      customers: customers, ltvRevenue: ltvRevenue,
      grossProfit: ltvRevenue * (inp.margin / 100) - spend,
      roas: spend > 0 ? ltvRevenue / spend : 0
    };
  }
  function allocate(inp) {
    // Greedy: give each next $10 to the channel with the best extra gross
    // profit; stop early if every extra $10 would lose money.
    var step = 10;
    var spends = DATA.channels.map(function () { return 0; });
    var remaining = Math.floor(inp.budget / step) * step;
    while (remaining >= step) {
      var bestIdx = -1, bestGain = 0;
      for (var i = 0; i < DATA.channels.length; i++) {
        var now = channelCalc(DATA.channels[i], spends[i], inp).grossProfit;
        var next = channelCalc(DATA.channels[i], spends[i] + step, inp).grossProfit;
        if (next - now > bestGain) { bestGain = next - now; bestIdx = i; }
      }
      if (bestIdx === -1) break;
      spends[bestIdx] += step;
      remaining -= step;
    }
    var rows = DATA.channels.map(function (ch, i) { return channelCalc(ch, spends[i], inp); });
    var allocated = spends.reduce(function (a, b) { return a + b; }, 0);
    return { rows: rows, allocated: allocated, heldBack: inp.budget - allocated };
  }
  function goalPlan(inp, targetCustomers) {
    var leads = inp.closeRate > 0 ? targetCustomers / (inp.closeRate / 100) : Infinity;
    var clicks = inp.conv > 0 ? leads / (inp.conv / 100) : Infinity;
    var impressions = inp.ctr > 0 ? clicks / (inp.ctr / 100) : Infinity;
    var budget = clicks * inp.cpc;
    var ltvRevenue = targetCustomers * inp.ticket * inp.lifetimePurchases;
    return {
      leads: leads, clicks: clicks, impressions: impressions, budget: budget,
      ltvRevenue: ltvRevenue, grossProfit: ltvRevenue * (inp.margin / 100) - budget
    };
  }
  function campaignVerdict(c, breakEvenRoas) {
    var roas = c.spend > 0 ? c.revenue / c.spend : 0;
    if (c.spend >= 100 && roas < breakEvenRoas) return { label: "Pause", cls: "pause", roas: roas };
    if (roas >= breakEvenRoas * 1.5 && c.customers > 0) return { label: "Scale", cls: "scale", roas: roas };
    return { label: "Watch", cls: "watch", roas: roas };
  }

  // ---- Rendering --------------------------------------------------------
  var INPUT_FIELDS = [
    ["inBudget", "budget"], ["inCpc", "cpc"], ["inCtr", "ctr"], ["inConv", "conv"],
    ["inClose", "closeRate"], ["inTicket", "ticket"], ["inMargin", "margin"], ["inLifetime", "lifetimePurchases"]
  ];
  function syncInputs() {
    INPUT_FIELDS.forEach(function (pair) { $(pair[0]).value = state.inputs[pair[1]]; });
    $("inBudgetRange").value = clamp(state.inputs.budget, 100, 10000);
    $("inTarget").value = state.targetCustomers;
  }
  function renderPresets() {
    $("presetRow").innerHTML = DATA.presets.map(function (p) {
      return '<button type="button" class="preset' + (p.id === state.presetId ? " active" : "") +
        '" data-preset="' + p.id + '"><strong>' + esc(p.name) + "</strong><small>" +
        esc(p.niche) + " · " + esc(p.city) + "</small></button>";
    }).join("");
    var p = preset();
    $("businessLine").textContent = p.name + " — " + p.niche + " in " + p.city +
      ". Demo numbers: edit anything below and the whole forecast updates.";
    document.documentElement.style.setProperty("--accent", p.accent);
  }
  function kpi(label, value, cls) {
    return '<div class="kpi ' + (cls || "") + '"><div class="v">' + value + '</div><div class="k">' + label + "</div></div>";
  }
  function renderForecast(inp, r) {
    var health = healthScore(inp, r);
    $("healthScore").textContent = health.total;
    $("healthVerdict").textContent = health.total >= 75 ? "Strong — ready to scale carefully"
      : health.total >= 55 ? "Workable — fix the weak spots first"
      : health.total >= 35 ? "Risky — improve before spending more"
      : "Do not scale yet — the maths does not work";
    $("scoreExplain").textContent = "Score breakdown: profitability " + num(health.profitability) + "/40 · " +
      "lifetime value vs acquisition cost " + num(health.ltvPart) + "/25 · landing-page conversion " +
      num(health.convPart) + "/20 · close rate " + num(health.closePart) + "/15.";
    $("kpiGrid").innerHTML =
      kpi("Customers / month", num(r.customers, 1)) +
      kpi("Cost per customer", isFinite(r.cac) ? money(r.cac) : "—", r.cac <= r.breakEvenCac ? "good" : "bad") +
      kpi("Break-even cost / customer", money(r.breakEvenCac)) +
      kpi("ROAS (lifetime)", num(r.roas, 2) + "×", r.roas >= r.breakEvenRoas ? "good" : "bad") +
      kpi("Break-even ROAS", num(r.breakEvenRoas, 2) + "×") +
      kpi("Gross profit / month", money(r.grossProfit), r.grossProfit >= 0 ? "good" : "bad") +
      kpi("Cost per lead", isFinite(r.costPerLead) ? money(r.costPerLead) : "—") +
      kpi("LTV : CAC", num(r.ltvToCac, 1) + " : 1", r.ltvToCac >= 3 ? "good" : r.ltvToCac >= 1 ? "warn" : "bad");

    var stages = [
      ["Ad impressions", r.impressions, num(r.impressions)],
      ["Clicks to your page", r.clicks, num(r.clicks)],
      ["Leads / enquiries", r.leads, num(r.leads, 1)],
      ["Paying customers", r.customers, num(r.customers, 1)],
      ["First-sale revenue", r.firstRevenue, money(r.firstRevenue)],
      ["Lifetime revenue", r.ltvRevenue, money(r.ltvRevenue)]
    ];
    var max = Math.max.apply(null, stages.map(function (s) { return s[1]; }).concat([1]));
    $("funnel").innerHTML = stages.map(function (s) {
      // Square-root scale so small end-of-funnel bars stay visible.
      var width = Math.max(2, Math.sqrt(s[1] / max) * 100);
      return '<div class="funnel-row"><div class="stage">' + s[0] + '</div>' +
        '<div class="bar-wrap"><div class="bar" style="width:' + width + '%"></div></div>' +
        '<div class="n">' + s[2] + "</div></div>";
    }).join("");

    $("breakEvenLine").textContent = r.grossProfit >= 0
      ? "At " + money(inp.budget) + "/month this plan clears break-even: you can pay up to " + money(r.breakEvenCac) +
        " per customer and still profit, and you are forecast at " + money(r.cac) + ". Keep real campaigns under that line."
      : "At " + money(inp.budget) + "/month this plan loses " + money(Math.abs(r.grossProfit)) +
        ": break-even is " + money(r.breakEvenCac) + " per customer but the forecast cost is " +
        (isFinite(r.cac) ? money(r.cac) : "unbounded") + ". Raise conversion, close rate, ticket or margin — or cut click costs — before spending.";
  }
  function renderScenarios(inp) {
    var kinds = [["Conservative", "conservative"], ["Expected", "expected"], ["Optimistic", "optimistic"]];
    var results = kinds.map(function (k) { return scenario(inp, k[1]); });
    var rows = [
      ["Customers / month", function (r) { return num(r.customers, 1); }],
      ["Cost per customer", function (r) { return isFinite(r.cac) ? money(r.cac) : "—"; }],
      ["Lifetime revenue", function (r) { return money(r.ltvRevenue); }],
      ["ROAS (lifetime)", function (r) { return num(r.roas, 2) + "×"; }],
      ["Gross profit / month", function (r) { return money(r.grossProfit); }]
    ];
    $("scenarioTable").innerHTML =
      "<thead><tr><th>Measure</th>" + kinds.map(function (k) { return "<th>" + k[0] + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (row) {
        return "<tr><td>" + row[0] + "</td>" + results.map(function (r) { return "<td>" + row[1](r) + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody>";
  }
  function renderChannels(inp) {
    var alloc = allocate(inp);
    var maxSpend = Math.max.apply(null, alloc.rows.map(function (r) { return r.spend; }).concat([1]));
    $("channelList").innerHTML = alloc.rows.map(function (r) {
      return '<div class="channel"><div class="channel-head"><div><strong>' + esc(r.channel.name) +
        '</strong><div class="intent">' + esc(r.channel.intent) + " · est. CPC " + money(r.cpc) + "</div></div>" +
        "<div><b>" + money(r.spend) + "</b> / month</div></div>" +
        '<div class="alloc-bar"><div style="width:' + (r.spend / maxSpend * 100) + '%"></div></div>' +
        '<div class="channel-stats"><span>Clicks <b>' + num(r.clicks) + "</b></span><span>Leads <b>" + num(r.leads, 1) +
        "</b></span><span>Customers <b>" + num(r.customers, 1) + "</b></span><span>ROAS <b>" + num(r.roas, 2) +
        "×</b></span><span>Gross profit <b>" + money(r.grossProfit) + "</b></span></div></div>";
    }).join("");
    var totalCustomers = alloc.rows.reduce(function (a, r) { return a + r.customers; }, 0);
    var totalProfit = alloc.rows.reduce(function (a, r) { return a + r.grossProfit; }, 0);
    $("channelSummary").textContent = "Recommended split spends " + money(alloc.allocated) + " of " + money(inp.budget) +
      " for about " + num(totalCustomers, 1) + " customers and " + money(totalProfit) + " gross profit." +
      (alloc.heldBack > 10
        ? " Hold back the remaining " + money(alloc.heldBack) + " — at current conversion it would buy clicks that lose money."
        : " The full budget earns its place at current numbers.");
    return alloc;
  }
  function renderGoal(inp, r) {
    var g = goalPlan(inp, state.targetCustomers);
    $("goalResult").innerHTML =
      '<div class="big">' + money(g.budget) + " / month</div>" +
      "<p>To win <strong>" + num(state.targetCustomers) + " customers</strong> you need about <strong>" + num(g.leads) +
      " leads</strong>, <strong>" + num(g.clicks) + " clicks</strong> and <strong>" + num(g.impressions) +
      " impressions</strong> at current rates. Lifetime revenue " + money(g.ltvRevenue) +
      ", gross profit " + money(g.grossProfit) + ".</p>" +
      (g.budget > inp.budget
        ? "<p>That is " + money(g.budget - inp.budget) + " more than the current budget — or improve conversion/close rate to close the gap without spending more.</p>"
        : "<p>Your current budget already covers this goal on paper.</p>");
    $("sensitivityLine").textContent = "Break-even landing-page conversion is " + pct(r.breakEvenConv, 2) +
      "; you are planning at " + pct(inp.conv) + ". Every extra point of conversion is worth about " +
      money(Math.abs(calc(Object.assign({}, inp, { conv: inp.conv + 1 })).grossProfit - r.grossProfit)) + "/month.";
    drawSensitivity(inp, r);
  }
  function drawSensitivity(inp, r) {
    var canvas = $("sensitivityChart");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
    var W = canvas.width, H = canvas.height, padL = 78, padR = 24, padT = 24, padB = 46;
    var maxConv = Math.max(20, inp.conv * 2);
    var points = [];
    for (var c = 0; c <= maxConv; c += maxConv / 60) {
      points.push([c, calc(Object.assign({}, inp, { conv: c })).grossProfit]);
    }
    var minY = Math.min.apply(null, points.map(function (p) { return p[1]; }).concat([0]));
    var maxY = Math.max.apply(null, points.map(function (p) { return p[1]; }).concat([1]));
    function X(v) { return padL + (v / maxConv) * (W - padL - padR); }
    function Y(v) { return padT + (1 - (v - minY) / (maxY - minY)) * (H - padT - padB); }
    ctx.clearRect(0, 0, W, H);
    ctx.font = "13px system-ui, sans-serif";
    ctx.strokeStyle = "#d9e4ec"; ctx.fillStyle = "#5b6b7a"; ctx.lineWidth = 1;
    [minY, 0, maxY].forEach(function (v) {
      ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(W - padR, Y(v)); ctx.stroke();
      ctx.fillText(money(v), 6, Y(v) + 4);
    });
    ctx.fillText("Landing-page conversion rate →", padL, H - 12);
    ctx.fillText("0%", X(0) - 6, H - 28);
    ctx.fillText(pct(maxConv, 0), X(maxConv) - 26, H - 28);
    // Profit line, green above zero and red below by drawing two passes.
    ctx.lineWidth = 3;
    [["#b91c1c", function (p) { return p[1] < 0; }], ["#15803d", function (p) { return p[1] >= 0; }]].forEach(function (pass) {
      ctx.strokeStyle = pass[0]; ctx.beginPath();
      var started = false;
      points.forEach(function (p) {
        if (pass[1](p) || Math.abs(p[1]) < (maxY - minY) * 0.02) {
          if (!started) { ctx.moveTo(X(p[0]), Y(p[1])); started = true; }
          else ctx.lineTo(X(p[0]), Y(p[1]));
        }
      });
      ctx.stroke();
    });
    if (isFinite(r.breakEvenConv) && r.breakEvenConv <= maxConv) {
      ctx.strokeStyle = "#b45309"; ctx.setLineDash([6, 5]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(X(r.breakEvenConv), padT); ctx.lineTo(X(r.breakEvenConv), H - padB); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#b45309";
      ctx.fillText("Break-even " + pct(r.breakEvenConv, 1), X(r.breakEvenConv) + 6, padT + 14);
    }
    ctx.fillStyle = "#14202b";
    ctx.beginPath(); ctx.arc(X(inp.conv), Y(r.grossProfit), 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillText("You: " + pct(inp.conv) + " · " + money(r.grossProfit), X(inp.conv) + 10, Y(r.grossProfit) - 10);
  }
  function renderCampaigns(r) {
    var totals = state.campaigns.reduce(function (a, c) {
      a.spend += c.spend; a.clicks += c.clicks; a.leads += c.leads; a.customers += c.customers; a.revenue += c.revenue;
      return a;
    }, { spend: 0, clicks: 0, leads: 0, customers: 0, revenue: 0 });
    var blendedRoas = totals.spend > 0 ? totals.revenue / totals.spend : 0;
    $("trackerTotals").innerHTML =
      kpi("Total spend", money(totals.spend)) +
      kpi("Revenue logged", money(totals.revenue)) +
      kpi("Blended ROAS", num(blendedRoas, 2) + "×", blendedRoas >= r.breakEvenRoas ? "good" : "bad") +
      kpi("Customers won", num(totals.customers)) +
      kpi("Real cost / customer", totals.customers > 0 ? money(totals.spend / totals.customers) : "—");
    $("campaignTable").innerHTML =
      "<thead><tr><th>Campaign</th><th>Spend</th><th>Clicks</th><th>Leads</th><th>Customers</th><th>Revenue</th><th>ROAS</th><th>Verdict</th><th></th></tr></thead><tbody>" +
      state.campaigns.map(function (c) {
        var v = campaignVerdict(c, r.breakEvenRoas);
        return "<tr><td><strong>" + esc(c.name) + "</strong><br><small>" + esc(c.channel) + "</small></td><td>" + money(c.spend) +
          "</td><td>" + num(c.clicks) + "</td><td>" + num(c.leads) + "</td><td>" + num(c.customers) + "</td><td>" +
          money(c.revenue) + "</td><td>" + num(v.roas, 2) + '×</td><td><span class="badge ' + v.cls + '">' + v.label +
          '</span></td><td><button type="button" class="delete-btn" data-delete="' + esc(c.id) + '" aria-label="Delete ' +
          esc(c.name) + '">×</button></td></tr>';
      }).join("") + "</tbody>";
  }
  function renderAdvice(inp, r, alloc) {
    var advice = [];
    if (r.grossProfit < 0) {
      advice.push("Do not increase budget yet. The plan loses " + money(Math.abs(r.grossProfit)) +
        "/month — first lift landing-page conversion towards " + pct(Math.max(inp.conv * 1.5, r.breakEvenConv)) +
        " with a clearer offer, reviews above the fold and one obvious call to action.");
    } else if (scenario(inp, "conservative").grossProfit >= 0) {
      advice.push("Even the conservative case profits (" + money(scenario(inp, "conservative").grossProfit) +
        "/month), so this budget is sturdy. Scale in 20% steps and re-check cost per customer against the " +
        money(r.breakEvenCac) + " break-even line each week.");
    } else {
      advice.push("The expected case profits but the conservative case does not. Start at half budget for two weeks, " +
        "prove the real conversion and close rates, then scale only if cost per customer stays under " + money(r.breakEvenCac) + ".");
    }
    var best = alloc.rows.slice().sort(function (a, b) { return b.grossProfit - a.grossProfit; })[0];
    if (best && best.spend > 0) {
      advice.push("Put the biggest share into " + best.channel.name + " (" + money(best.spend) +
        "/month in the recommended split) — it returns the most gross profit (" + money(best.grossProfit) + ") before its audience saturates.");
    }
    if (inp.conv < 5) {
      advice.push("Your landing page converts at " + pct(inp.conv) + ". Each extra point is worth about " +
        money(Math.abs(calc(Object.assign({}, inp, { conv: inp.conv + 1 })).grossProfit - r.grossProfit)) +
        "/month — a faster page, one offer and tap-to-call/WhatsApp buttons usually beat buying more clicks.");
    }
    if (inp.closeRate < 30) {
      advice.push("Only " + pct(inp.closeRate, 0) + " of leads become customers. Replying within 5 minutes and sending one polite follow-up " +
        "the next day is typically the cheapest growth lever a small business has.");
    }
    if (r.ltvToCac >= 3) {
      advice.push("Lifetime value is " + num(r.ltvToCac, 1) + "× acquisition cost — healthy. You can afford a stronger first-offer " +
        "(free check-up, first-clean discount) to win customers competitors cannot profitably chase.");
    } else if (r.ltvToCac > 0) {
      advice.push("Lifetime value is only " + num(r.ltvToCac, 1) + "× acquisition cost. Repeat bookings, care plans or memberships " +
        "that raise lifetime purchases will do more for profit than any ad tweak.");
    }
    var pause = state.campaigns.filter(function (c) { return campaignVerdict(c, r.breakEvenRoas).label === "Pause"; });
    if (pause.length) {
      advice.push("Pause or rebuild: " + pause.map(function (c) { return c.name; }).join(", ") +
        " — spending below break-even ROAS (" + num(r.breakEvenRoas, 2) + "×). Move that money to a Scale campaign.");
    }
    $("adviceList").innerHTML = advice.map(function (a) { return "<li>" + esc(a) + "</li>"; }).join("");
  }
  function render() {
    var inp = state.inputs;
    var r = calc(inp);
    renderPresets();
    renderForecast(inp, r);
    renderScenarios(inp);
    var alloc = renderChannels(inp);
    renderGoal(inp, r);
    renderCampaigns(r);
    renderAdvice(inp, r, alloc);
    save();
    return { result: r, alloc: alloc };
  }

  // ---- Actions ----------------------------------------------------------
  function toast(msg) { $("toast").textContent = msg; }
  function copyText(text, doneMsg) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast(doneMsg); }
      catch (e) { toast("Copy failed — select the report text manually."); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
    } else fallback();
  }
  function buildReport() {
    var inp = state.inputs, r = calc(inp), p = preset(), alloc = allocate(inp);
    var lines = [
      "AdFlow plan — " + p.name + " (" + p.niche + ", " + p.city + ")",
      "",
      "Monthly budget: " + money(inp.budget) + " · CPC " + money(inp.cpc) + " · page conversion " + pct(inp.conv) +
        " · close rate " + pct(inp.closeRate, 0),
      "Forecast: " + num(r.clicks) + " clicks → " + num(r.leads, 1) + " leads → " + num(r.customers, 1) + " customers",
      "Cost per customer: " + money(r.cac) + " (break-even " + money(r.breakEvenCac) + ")",
      "Lifetime revenue: " + money(r.ltvRevenue) + " · ROAS " + num(r.roas, 2) + "× (break-even " + num(r.breakEvenRoas, 2) + "×)",
      "Gross profit: " + money(r.grossProfit) + "/month · campaign health " + healthScore(inp, r).total + "/100",
      "",
      "Recommended channel split:"
    ];
    alloc.rows.forEach(function (row) {
      lines.push("- " + row.channel.name + ": " + money(row.spend) + "/month → ~" + num(row.customers, 1) + " customers");
    });
    if (alloc.heldBack > 10) lines.push("- Hold back: " + money(alloc.heldBack) + " (would lose money at current conversion)");
    lines.push("", "Estimates only — judge real campaigns weekly against the break-even line.");
    return lines.join("\n");
  }
  function exportCsv() {
    var r = calc(state.inputs);
    var rows = [["Campaign", "Channel", "Spend", "Clicks", "Leads", "Customers", "Revenue", "ROAS", "Verdict"]];
    state.campaigns.forEach(function (c) {
      var v = campaignVerdict(c, r.breakEvenRoas);
      rows.push([c.name, c.channel, c.spend, c.clicks, c.leads, c.customers, c.revenue, v.roas.toFixed(2), v.label]);
    });
    var csv = rows.map(function (row) {
      return row.map(function (cell) { return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\n");
    var blob = new Blob([csv], { type: "text/csv" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "adflow-campaigns.csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
    toast("Campaigns exported as CSV.");
  }

  function bind() {
    $("presetRow").addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-preset]") : null;
      if (!btn) return;
      var p = DATA.presets.filter(function (x) { return x.id === btn.getAttribute("data-preset"); })[0];
      if (!p) return;
      state.presetId = p.id;
      state.inputs = JSON.parse(JSON.stringify(p.inputs));
      state.targetCustomers = p.targetCustomers;
      syncInputs(); render();
      toast("Loaded " + p.name + " demo numbers.");
    });
    INPUT_FIELDS.forEach(function (pair) {
      $(pair[0]).addEventListener("input", function () {
        var v = parseFloat($(pair[0]).value);
        if (!isFinite(v)) return;
        state.inputs[pair[1]] = v;
        if (pair[1] === "budget") $("inBudgetRange").value = clamp(v, 100, 10000);
        render();
      });
    });
    $("inBudgetRange").addEventListener("input", function () {
      state.inputs.budget = parseFloat($("inBudgetRange").value) || 0;
      $("inBudget").value = state.inputs.budget;
      render();
    });
    $("inTarget").addEventListener("input", function () {
      var v = parseInt($("inTarget").value, 10);
      if (isFinite(v) && v > 0) { state.targetCustomers = v; render(); }
    });
    $("campaignForm").addEventListener("submit", function (e) {
      e.preventDefault();
      state.campaigns.unshift({
        id: "c" + Date.now(),
        name: $("cfName").value.trim(),
        channel: $("cfChannel").value,
        spend: parseFloat($("cfSpend").value) || 0,
        clicks: parseInt($("cfClicks").value, 10) || 0,
        leads: parseInt($("cfLeads").value, 10) || 0,
        customers: parseInt($("cfCustomers").value, 10) || 0,
        revenue: parseFloat($("cfRevenue").value) || 0
      });
      e.target.reset();
      render();
      toast("Campaign added to the tracker.");
    });
    $("campaignTable").addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-delete]") : null;
      if (!btn) return;
      state.campaigns = state.campaigns.filter(function (c) { return c.id !== btn.getAttribute("data-delete"); });
      render();
      toast("Campaign removed.");
    });
    $("copyReportBtn").addEventListener("click", function () { copyText(buildReport(), "Report copied — paste it into an email or proposal."); });
    $("printBtn").addEventListener("click", function () { window.print(); });
    $("csvBtn").addEventListener("click", exportCsv);
    $("resetBtn").addEventListener("click", function () {
      state = defaultState();
      syncInputs(); render();
      toast("Demo data reset.");
    });
  }

  function init() {
    $("cfChannel").innerHTML = DATA.channels.map(function (ch) {
      return '<option value="' + esc(ch.name) + '">' + esc(ch.name) + "</option>";
    }).join("");
    syncInputs();
    bind();
    render();
  }
  init();

  // Exposed for verification and reuse.
  window.AdFlow = { calc: calc, allocate: allocate, goalPlan: goalPlan, healthScore: healthScore, campaignVerdict: campaignVerdict, scenario: scenario };
})();
