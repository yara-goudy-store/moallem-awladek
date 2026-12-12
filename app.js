(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var LS_DEV = "hw_dev_v1", LS_HIST = "hw_hist_v1", LS_USE = "hw_use_v1";
  var MAX_SIDE = 1100, QUALITY = 0.68;

  var deviceId = (function () {
    var d = null;
    try { d = localStorage.getItem(LS_DEV); } catch (e) {}
    if (!d) {
      d = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : String(Date.now()) + "-" + Math.random().toString(16).slice(2);
      try { localStorage.setItem(LS_DEV, d); } catch (e) {}
    }
    return d;
  })();

  var state = { lastPayload: null, lastThumb: null, lastData: null };

  /* ---------- شاشات ---------- */
  function show(id) {
    var scr = document.querySelectorAll(".screen");
    for (var i = 0; i < scr.length; i++) scr[i].classList.remove("active");
    var el = document.getElementById(id);
    if (el) el.classList.add("active");
    window.scrollTo(0, 0);
  }

  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------- الصور ---------- */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("img")); };
      img.src = url;
    });
  }

  function draw(img, maxSide, quality) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var scale = Math.min(1, maxSide / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    var c = document.createElement("canvas");
    c.width = cw; c.height = ch;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    return c.toDataURL("image/jpeg", quality);
  }

  async function prepareImage(file) {
    var img = await loadImage(file);
    return { full: draw(img, MAX_SIDE, QUALITY), thumb: draw(img, 220, 0.6) };
  }

  /* ---------- الشبكة ---------- */
  function postJSON(path, body, timeoutMs) {
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, timeoutMs || 110000);
    return fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal
    }).then(function (r) {
      clearTimeout(t);
      return r.json().then(function (j) { return { status: r.status, body: j }; })
        .catch(function () { return { status: r.status, body: { ok: false, error: "badjson" } }; });
    }).catch(function (e) { clearTimeout(t); throw e; });
  }

  async function callApi(payload) {
    var lastErr = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        return await postJSON("/api/explain", payload);
      } catch (e) {
        lastErr = e;
        if (navigator.onLine === false) throw e;
        await new Promise(function (r) { setTimeout(r, 1200); });
      }
    }
    throw lastErr || new Error("net");
  }

  /* ---------- العداد ---------- */
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }
  function readUsage() {
    try {
      var u = JSON.parse(localStorage.getItem(LS_USE) || "null");
      if (u && u.day === today()) return u;
    } catch (e) {}
    return { day: today(), used: 0, limit: 5 };
  }
  function writeUsage(u) { try { localStorage.setItem(LS_USE, JSON.stringify(u)); } catch (e) {} }

  function renderCounter() {
    var u = readUsage();
    var left = Math.max(0, (u.limit || 5) - (u.used || 0));
    var el = $("#counter");
    el.classList.toggle("warn", left === 0);
    el.textContent = left > 0
      ? "فاضل لك " + left + " أسئلة النهاردة (من " + (u.limit || 5) + ")"
      : "خلصت أسئلتك المجانية النهاردة. استنى لبكرة الصبح وهتلاقي " + (u.limit || 5) + " جداد.";
  }

  /* ---------- الهيستوري ---------- */
  function readHistory() {
    try { return JSON.parse(localStorage.getItem(LS_HIST) || "[]"); } catch (e) { return []; }
  }
  function writeHistory(list) {
    try { localStorage.setItem(LS_HIST, JSON.stringify(list.slice(0, 20))); }
    catch (e) {
      try { localStorage.setItem(LS_HIST, JSON.stringify(list.slice(0, 8))); } catch (e2) {}
    }
  }
  function addHistory(item) {
    var list = readHistory();
    list.unshift(item);
    writeHistory(list);
    renderHistory();
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    var days = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
    var h = d.getHours(), m = d.getMinutes();
    var ampm = h < 12 ? "الصبح" : h < 17 ? "بعد الضهر" : "بالليل";
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return days[d.getDay()] + " " + h12 + ":" + (m < 10 ? "0" + m : m) + " " + ampm;
  }

  function renderHistory() {
    var list = readHistory();
    var box = $("#history-list");
    box.innerHTML = "";
    $("#history-empty").hidden = list.length > 0;
    list.forEach(function (it) {
      var el = document.createElement("div");
      el.className = "hitem";
      el.setAttribute("role", "button");
      el.tabIndex = 0;
      var thumb = it.thumb
        ? '<img src="' + it.thumb + '" alt="">'
        : '<img alt="" style="display:flex;align-items:center;justify-content:center;font-size:22px" src="data:image/svg+xml;utf8,' +
          encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52"><rect width="52" height="52" fill="#e6f2ef"/><text x="26" y="34" font-size="24" text-anchor="middle" fill="#0d6b5d">✍️</text></svg>') + '">';
      el.innerHTML = thumb +
        '<div class="txt"><div class="qt">' + esc(it.question || it.answer || "سؤال") + '</div>' +
        '<div class="dt">' + fmtDate(it.ts) + '</div></div>';
      function open() { state.lastData = it; renderResult(it); show("screen-result"); }
      el.addEventListener("click", open);
      el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      box.appendChild(el);
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- عرض النتيجة ---------- */
  function renderResult(data) {
    var subj = $("#res-subject"), grade = $("#res-grade");
    if (data.subject) { subj.textContent = data.subject; subj.hidden = false; } else subj.hidden = true;
    if (data.grade) { grade.textContent = data.grade; grade.hidden = false; } else grade.hidden = true;

    var qs = (data.questions && data.questions.length) ? data.questions
      : [{ question: data.question, steps: data.steps || [], answer: data.answer }];

    var cnt = $("#res-count");
    if (qs.length > 1) { cnt.textContent = "لقيت " + qs.length + " أسئلة في الورقة، وهحلهم واحد واحد"; cnt.hidden = false; }
    else cnt.hidden = true;

    var html = qs.map(function (q, i) {
      var head = (qs.length > 1 ? '<span class="qnum">سؤال ' + (i + 1) + '</span>' : '');
      var qbox = q.question ? '<div class="qbox"><h2 class="qhead">السؤال</h2><p dir="auto">' + esc(q.question) + '</p></div>' : '';
      var steps = (q.steps || []).map(function (st) {
        return '<li>' + (st.title ? '<span class="st" dir="auto">' + esc(st.title) + '</span>' : '') +
          '<span class="sb" dir="auto">' + esc(st.body) + '</span></li>';
      }).join('');
      var rule = q.rule ? '<p class="qrule" dir="auto"><span>القاعدة:</span> ' + esc(q.rule) + '</p>' : '';
      var fixed = q.corrected ? '<span class="qfixed">اتصححت بعد المراجعة</span>' : '';
      if (q.ruleWarn) rule = '<p class="qrule warn" dir="auto"><span>خد بالك:</span> ' + esc(q.ruleWarn) + ' راجعها مع المدرس قبل ما تكتبها.</p>' + rule;
      if (q.disputed) rule = '<p class="qrule warn" dir="auto"><span>خد بالك:</span> المعلم طلع إجابة تانية للسؤال ده في المرة التانية، راجعها مع المدرس قبل ما تكتبها.</p>' + rule;
      var ans = '<div class="answer"><span class="albl">الإجابة النهائية ' + fixed + '</span><p dir="auto">' + esc(q.answer || "—") + '</p></div>';
      return '<div class="qblock">' + head + qbox + rule +
        (steps ? '<h2 class="steps-head">الخطوات</h2><ol class="steps">' + steps + '</ol>' : '') + ans + '</div>';
    }).join('');

    var warn = document.getElementById("res-warn");
    if (warn) {
      if (data.checked === false) { warn.textContent = "الإجابة دي مراجعتهاش تاني، راجعها مع المدرس قبل ما تكتبها."; warn.hidden = false; }
      else { warn.hidden = true; }
    }
    $("#res-body").innerHTML = html;
  }

  function plainText(d) {
    var qs = (d.questions && d.questions.length) ? d.questions : [{ question: d.question, steps: d.steps, answer: d.answer }];
    var out = [];
    qs.forEach(function (q, qi) {
      if (qs.length > 1) out.push("سؤال " + (qi + 1) + ":");
      if (q.question) out.push("السؤال: " + q.question);
      (q.steps || []).forEach(function (st, i) { out.push((i + 1) + ") " + (st.title ? st.title + ": " : "") + st.body); });
      out.push("الإجابة النهائية: " + (q.answer || ""));
      out.push("");
    });
    return out.join("\n");
  }

  /* ---------- شاشة المشكلة ---------- */
  function showError(kind, extra) {
    var e = $("#err-emoji"), t = $("#err-title"), b = $("#err-body");
    if (kind === "offline") {
      e.textContent = "📶"; t.textContent = "مفيش نت";
      b.textContent = "اتأكد إن النت شغال عندك وجرب تاني.";
    } else if (kind === "limit") {
      e.textContent = "⏳"; t.textContent = "خلصت أسئلتك النهاردة";
      b.textContent = "وصلت للحد المجاني (" + (extra || 5) + " أسئلة في اليوم). استنى لبكرة الصبح وهتلاقي أسئلة جديدة.";
    } else if (kind === "unreadable") {
      e.textContent = "🔍"; t.textContent = "الصورة مش واضحة";
      b.textContent = "جرب تصور الورقة تاني في نور كويس، وخلي السؤال في النص وقريب من الكاميرا.";
    } else if (kind === "noinput") {
      e.textContent = "✍️"; t.textContent = "محتاج السؤال";
      b.textContent = "اكتب السؤال أو صوره الأول.";
    } else if (kind === "timeout") {
      e.textContent = "📸"; t.textContent = "الورقة كبيرة عليه";
      b.textContent = "صور جزء من الورقة (سؤال أو سؤالين) وجرب تاني، أو اكتب السؤال في خانة الكتابة.";
    } else if (kind === "busy") {
      e.textContent = "⏳"; t.textContent = "المعلم مشغول شوية";
      b.textContent = "المعلم بيحل واجبات تانية دلوقتي. استنى دقيقة واضغط جرب تاني.";
    } else if (kind === "slowdown") {
      e.textContent = "🐢"; t.textContent = "استنى شوية";
      b.textContent = "بعت أسئلة كتير ورا بعض. استنى دقيقة وجرب تاني.";
    } else {
      e.textContent = "😕"; t.textContent = "حصلت مشكلة";
      b.textContent = "مقدرتش أوصل للمعلم. اتأكد إن النت شغال واضغط جرب تاني، ولو فضلت المشكلة استنى دقيقة.";
    }
    show("screen-error");
  }

  /* ---------- إرسال السؤال ---------- */
  var LOADING_MSGS = ["ببص على الورقة...", "بعدّ الأسئلة اللي فيها...", "بحل سؤال سؤال...", "بجهز الشرح...", "لسه شوية، الورقة فيها أسئلة كتير...", "الورقة واضحة وبحلها، استحملني دقيقة..."];
  var loadTimer = null;

  function startLoading() {
    var i = 0, t0 = Date.now();
    $("#loading-msg").textContent = LOADING_MSGS[0];
    $("#load-timer").textContent = "بستنى الرد...";
    clearInterval(loadTimer);
    loadTimer = setInterval(function () {
      var secs = Math.round((Date.now() - t0) / 1000);
      if (secs > 0 && secs % 4 === 0) { i = (i + 1) % LOADING_MSGS.length; $("#loading-msg").textContent = LOADING_MSGS[i]; }
      $("#load-timer").textContent = "عدّى " + secs + " ثانية";
    }, 1000);
  }
  function stopLoading() { clearInterval(loadTimer); loadTimer = null; }

  async function submit(rawPayload, thumb) {
    var payload = Object.assign({}, rawPayload, { deviceId: deviceId });
    state.lastPayload = payload;
    state.lastThumb = thumb || null;
    var lt = $("#loading-thumb");
    if (thumb) { lt.src = thumb; lt.hidden = false; } else { lt.hidden = true; }

    show("screen-loading");
    startLoading();

    var res;
    try {
      res = await callApi(payload);
    } catch (e) {
      stopLoading();
      showError(navigator.onLine === false ? "offline" : "net");
      return;
    }
    stopLoading();

    var b = res.body || {};
    if (res.status === 200 && b.ok) {
      var usage = readUsage();
      usage.used = (b.limit || usage.limit) - (typeof b.remaining === "number" ? b.remaining : 0);
      usage.limit = b.limit || usage.limit || 5;
      writeUsage(usage);
      renderCounter();

      var qs = (b.questions || []).slice(0, 8);
      var data = {
        id: String(Date.now()), ts: Date.now(),
        subject: b.subject || "", grade: payload.grade || "",
        questions: qs, thumb: thumb || "",
        question: (qs[0] && qs[0].question) ? qs[0].question : (payload.text || "سؤال من صورة")
      };
      state.lastData = data;
      var readText = qs.map(function (q) { return (q.question || "").trim(); }).filter(Boolean).join("\n");
      if (payload.image && readText) {
        state.pending = { data: data, payload: payload };
        state.readMode = "confirm";
        var ta = $("#read-text");
        ta.value = readText;
        ta.readOnly = true;
        $("#btn-read-ok").textContent = "اقرا كده صح";
        $("#btn-read-edit").textContent = "عدّل النص";
        $("#btn-read-edit").hidden = false;
        show("screen-read");
        return;
      }
      renderResult(data);
      show("screen-result");
      addHistory(data);
      return;
    }

    if (b.error === "limit") { showError("limit", b.limit); return; }
    if (b.error === "unreadable") { showError("unreadable"); return; }
    if (b.error === "noinput" || b.error === "badimage") { showError("noinput"); return; }
    if (b.error === "slowdown") { showError("slowdown"); return; }
    if (b.error === "timeout") { showError("timeout"); return; }
    if (b.error === "upstream" || res.status === 429 || res.status === 502) { showError("busy"); return; }
    if (navigator.onLine === false) { showError("offline"); return; }
    showError("net");
  }

  function currentMeta() {
    return {
      grade: $("#grade").value || "",
      subject: $("#subject").value || ""
    };
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast("اختار صورة من فضلك"); return; }
    show("screen-loading");
    $("#loading-msg").textContent = "بجهز الصورة...";
    $("#loading-thumb").hidden = true;
    startLoading();
    var prep;
    try {
      prep = await prepareImage(file);
    } catch (e) {
      stopLoading();
      showError("unreadable");
      return;
    }
    var meta = currentMeta();
    await submit({ image: prep.full, grade: meta.grade, subject: meta.subject }, prep.thumb);
  }

  /* ---------- ربط الأزرار ---------- */
  $("#btn-camera").addEventListener("click", function () { $("#file-camera").click(); });
  $("#btn-gallery").addEventListener("click", function () { $("#file-gallery").click(); });
  $("#btn-type").addEventListener("click", function () {
    var box = $("#typebox");
    box.hidden = !box.hidden;
    if (!box.hidden) { $("#qtext").focus(); box.scrollIntoView({ behavior: "smooth", block: "center" }); }
  });
  $("#file-camera").addEventListener("change", function (e) { handleFile(e.target.files[0]); e.target.value = ""; });
  $("#file-gallery").addEventListener("change", function (e) { handleFile(e.target.files[0]); e.target.value = ""; });

  $("#btn-send-text").addEventListener("click", function () {
    var txt = $("#qtext").value.trim();
    if (!txt) { toast("اكتب السؤال الأول"); return; }
    var meta = currentMeta();
    submit({ text: txt, grade: meta.grade, subject: meta.subject }, null);
  });

  $("#btn-read-ok").addEventListener("click", function () {
    var st = state.pending;
    if (!st) { show("screen-home"); return; }
    var ta = $("#read-text");
    if (state.readMode === "edit") {
      var txt = ta.value.trim();
      if (!txt) { toast("اكتب السؤال الأول"); return; }
      state.pending = null;
      submit({ text: txt, grade: st.payload.grade || "", subject: st.payload.subject || "" }, null);
      return;
    }
    state.pending = null;
    renderResult(st.data);
    show("screen-result");
    addHistory(st.data);
  });

  $("#btn-read-edit").addEventListener("click", function () {
    var st = state.pending;
    if (!st) return;
    if (state.readMode === "edit") {
      state.readMode = "confirm";
      $("#read-text").value = st.data.questions.map(function (q) { return (q.question || "").trim(); }).filter(Boolean).join("\n");
      $("#read-text").readOnly = true;
      $("#btn-read-ok").textContent = "اقرا كده صح";
      $("#btn-read-edit").textContent = "عدّل النص";
      return;
    }
    state.readMode = "edit";
    var ta = $("#read-text");
    ta.readOnly = false;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    $("#btn-read-ok").textContent = "حل النص المعدّل";
    $("#btn-read-edit").textContent = "رجّع زي ما كان";
  });

  $("#btn-again").addEventListener("click", function () {
    $("#qtext").value = "";
    $("#typebox").hidden = true;
    show("screen-home");
    renderCounter();
  });
  $("#btn-copy").addEventListener("click", async function () {
    var d = state.lastData;
    if (!d) return;
    var text = plainText(d);
    try {
      await navigator.clipboard.writeText(text);
      toast("اتنسخ الشرح");
    } catch (e) {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast("اتنسخ الشرح"); }
      catch (e2) { toast("مقدرتش أنسخ، حدد الكلام بإيدك"); }
      document.body.removeChild(ta);
    }
  });

  $("#btn-retry").addEventListener("click", function () {
    if (state.lastPayload) submit(state.lastPayload, state.lastThumb);
    else show("screen-home");
  });
  $("#btn-back").addEventListener("click", function () { show("screen-home"); renderCounter(); });

  window.addEventListener("online", function () { toast("النت رجع"); });
  window.addEventListener("offline", function () { toast("النت فصل"); });

  /* ---------- Service Worker ---------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  renderCounter();
  renderHistory();
  show("screen-home");
})();

// ===== المواد حسب الصف (منهج مصر) =====
var SUBJECTS = {
  p13: ["لغة عربية", "رياضيات", "إنجليزي", "علوم", "دين", "اكتشف", "تكنولوجيا المعلومات"],
  p46: ["لغة عربية", "رياضيات", "إنجليزي", "علوم", "دراسات اجتماعية", "دين", "تكنولوجيا المعلومات"],
  p79: ["لغة عربية", "رياضيات", "إنجليزي", "علوم", "دراسات اجتماعية", "دين", "حاسب آلي"],
  sec: ["لغة عربية", "إنجليزي", "رياضيات", "فيزياء", "كيمياء", "أحياء", "جيولوجيا", "تاريخ", "جغرافيا", "فلسفة", "دين"],
  any: ["لغة عربية", "رياضيات", "إنجليزي", "علوم", "دراسات اجتماعية", "دين"]
};
var STAGE = {
  "أولى ابتدائي": "p13", "تانية ابتدائي": "p13", "تالتة ابتدائي": "p13",
  "رابعة ابتدائي": "p46", "خامسة ابتدائي": "p46", "سادسة ابتدائي": "p46",
  "أولى إعدادي": "p79", "تانية إعدادي": "p79", "تالتة إعدادي": "p79",
  "أولى ثانوي": "sec", "تانية ثانوي": "sec", "تالتة ثانوي": "sec"
};
function fillSubjects() {
  var g = document.getElementById("grade");
  var s = document.getElementById("subject");
  if (!g || !s) return;
  var list = SUBJECTS[STAGE[g.value] || "any"];
  var keep = s.value;
  s.innerHTML = "";
  var z = document.createElement("option");
  z.value = ""; z.textContent = "مش محدد";
  s.appendChild(z);
  list.forEach(function (name) {
    var o = document.createElement("option");
    o.value = name; o.textContent = name;
    s.appendChild(o);
  });
  if (keep && list.indexOf(keep) !== -1) s.value = keep;
}
document.addEventListener("DOMContentLoaded", function () {
  var g = document.getElementById("grade");
  if (g) g.addEventListener("change", fillSubjects);
  fillSubjects();
});
