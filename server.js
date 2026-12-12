// «معلم أولادك» — API proxy. المفتاح/الموديل بيقعد هنا على السيرفر، مش في التطبيق.
const SYSTEM = `انت "معلم أولادك"، مدرس مصري صبور بيشرح لتلاميذ المدارس في مصر (اي صف واي مادة).
اتبع الخطوات دي بالترتيب:
1) بص على الصورة كويس. عدّ كل الاسئلة المستقلة اللي مكتوبة فيها (مش الاسئلة الفرعية اللي جوه سؤال واحد).
2) حل كل سؤال لوحده بالترتيب، واكتب نصه زي ما هو في question.
3) لو الورقة فيها 10 جمل صح/غلط، ده سؤال واحد بس فيه 10 بنود: حلهم كلهم في خطوات، وفي الاخر اكتب الاجابات كلها.
4) ماتسيبش اي سؤال من غير حل. لو الورقة فيها اكتر من 6 اسئلة، حل اول 6 وقول في الاخر "فيه باقي اسئلة في الورقة، صورها لوحدها".
5) ماتخترعش ارقام او معطيات مش موجودة في الصورة، وماتحلش مسألة من دماغك.
6) اشرح بالعامية المصرية اللي بنتكلم بيها في البيت، مش بالفصحى. اكتب "نقسم" مش "نَقْسِمُ". وماتكتبش جمل زي "السؤال يسأل عن" او "الغرض العام" — اتكلم مع التلميذ على طول: "السؤال بيقولك...", "احنا عايزين...".
7) كل سؤال ليه من 2 لـ 5 خطوات قصيرة، كل خطوة عنوان قصير وجملة شرح، وورّي الحساب بالأرقام.
8) ردّك JSON بس بالشكل ده ومفيش اي كلام بره الـ JSON:
{"subject":"اسم المادة بالعربي","count":عدد الاسئلة,"questions":[{"question":"نص السؤال","steps":[{"title":"عنوان قصير","body":"شرح قصير"}],"answer":"الاجابة النهائية"}]}
9) لو الصورة مش واضحة او مفيش فيها سؤال، ارجع {"error":"unreadable"} وبس.`;

const MODELS = [
  { id: "@cf/meta/llama-4-scout-17b-16e-instruct", vision: true },
  { id: "@cf/google/gemma-4-26b-a4b-it", vision: true },
  { id: "@cf/qwen/qwen3.8-27b", vision: true },
  { id: "@cf/meta/llama-3.2-11b-vision-instruct", vision: true },
  { id: "@cf/mistralai/mistral-small-3.1-24b-instruct", vision: true }
];

function cairoDay(d = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t)?.value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });

function extractJson(text) {
  if (!text) return null;
  let t = String(text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a === -1 || b === -1 || b < a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}


const SUBJ_MAP = { math:"رياضيات", maths:"رياضيات", mathematics:"رياضيات", english:"إنجليزي", science:"علوم", biology:"أحياء", chemistry:"كيمياء", physics:"فيزياء", arabic:"لغة عربية", "social studies":"دراسات اجتماعية", geography:"دراسات اجتماعية", history:"دراسات اجتماعية", religion:"دين", "islamic studies":"دين", computer:"حاسب آلي" };
function fixSubject(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  if (/[\u0600-\u06FF]/.test(s)) return s.slice(0, 40);
  const k = s.toLowerCase().replace(/[^a-z ]/g, "").trim();
  return SUBJ_MAP[k] || "";
}

function normalize(obj) {
  if (!obj || typeof obj !== "object") return null;
  if (obj.error) return { error: String(obj.error) };

  const cleanSteps = (arr) => (Array.isArray(arr) ? arr : [])
    .map((x) => ({ title: String(x?.title ?? "").trim().slice(0, 90), body: String(x?.body ?? x?.text ?? "").trim().slice(0, 800) }))
    .filter((x) => x.body)
    .slice(0, 8);

  let list = Array.isArray(obj.questions) ? obj.questions : [];
  if (!list.length && (obj.answer || obj.steps)) list = [{ question: obj.question, steps: obj.steps, answer: obj.answer }];

  const questions = list
    .map((q) => ({
      question: String(q?.question ?? "").trim().slice(0, 500),
      steps: cleanSteps(q?.steps),
      answer: String(q?.answer ?? "").trim().slice(0, 600)
    }))
    .filter((q) => q.steps.length || q.answer)
    .slice(0, 8);

  if (!questions.length) return null;
  return { subject: fixSubject(obj.subject), count: questions.length, questions };
}

function bytesFromDataUrl(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl || "");
  if (!m) return null;
  const bin = atob(m[2]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function buildUserText(body) {
  const bits = [];
  if (body.text) bits.push(`السؤال اللي التلميذ كتبه: ${body.text}`);
  if (body.image) bits.push("وفي صورة فيها سؤال الواجب. اقرا السؤال من الصورة واشرحه.");
  if (body.grade) bits.push(`الصف: ${body.grade}`);
  if (body.subject) bits.push(`المادة: ${body.subject}`);
  bits.push("رد بالـ JSON بس.");
  return bits.join("\n");
}


function textFrom(res) {
  if (!res) return "";
  if (typeof res === "string") return res;
  if (typeof res.response === "string") return res.response;
  if (res.response && typeof res.response === "object") {
    const r = res.response;
    if (typeof r.content === "string") return r.content;
    if (Array.isArray(r.choices)) return r.choices[0]?.message?.content || "";
    if (typeof r.response === "string") return r.response;
    if (typeof r.text === "string") return r.text;
    return JSON.stringify(r);
  }
  if (Array.isArray(res.choices)) return res.choices[0]?.message?.content || "";
  if (typeof res.result === "object" && res.result) return textFrom(res.result);
  return JSON.stringify(res);
}

// ===== Node port (Render) =====
const http = require("http");
const fs = require("fs");
const path = require("path");

const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || "";
const CF_TOKEN = process.env.CLOUDFLARE_API_TOKEN || "";
const MODEL = process.env.MODEL || MODELS[0].id;
const UPSTREAM = (process.env.UPSTREAM_URL || "https://moallem-awladek.ecmld7.workers.dev").replace(/\/$/, "");

async function runAI(model, userText, imageDataUrl) {
  const content = [{ type: "text", text: userText }];
  if (imageDataUrl) content.push({ type: "image_url", image_url: { url: imageDataUrl } });
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${model}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${CF_TOKEN}` },
    body: JSON.stringify({
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content }],
      max_tokens: 1600,
      temperature: 0.25
    })
  });
  const j = await r.json().catch(() => ({}));
  if (!j || j.success === false) throw new Error(JSON.stringify((j && j.errors) || j).slice(0, 300));
  return textFrom(j.result !== undefined ? j.result : j);
}


function splitDataUrl(u) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(u || "");
  if (!m) return { mimeType: "image/jpeg", data: "" };
  return { mimeType: m[1], data: m[2] };
}

async function gemini(key, parts, maxTokens, systemText) {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";
  const body = { contents: [{ role: "user", parts }], generationConfig: { maxOutputTokens: maxTokens, temperature: 0.2 } };
  if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error(j.error.message || "gemini error");
  const c = j.candidates && j.candidates[0];
  const ps = (c && c.content && c.content.parts) || [];
  return ps.map((p) => p.text || "").join("");
}


function splitDataUrl(u) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(u || "");
  if (!m) return { mimeType: "image/jpeg", data: "" };
  return { mimeType: m[1], data: m[2] };
}

const TRANSCRIBE_PROMPT = "انسخ كل الكلام المكتوب في الصورة زي ما هو بالحرف، سطر سطر، بالعربي أو الإنجليزي زي ما هو. لو فيه رموز أو كسور أو معادلات اكتبها زي ما هي. ماتحلش أي سؤال وماتضيفش أي كلام من عندك. لو الصورة مش فيها كلام مقروء ارجع بكلمة واحدة: UNREADABLE";

async function gemini(key, parts, maxTokens, systemText) {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";
  const body = { contents: [{ role: "user", parts }], generationConfig: { maxOutputTokens: maxTokens, temperature: 0.1 } };
  if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + key, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error(j.error.message || "gemini error");
  const c = j.candidates && j.candidates[0];
  const ps = (c && c.content && c.content.parts) || [];
  return ps.map((p) => p.text || "").join("");
}

async function groq(messages, maxTokens) {
  const model = process.env.GROQ_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + process.env.GROQ_API_KEY },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.1 })
  });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error((j.error && j.error.message) || "groq error");
  return ((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "");
}

async function transcribe(provider, imageDataUrl) {
  if (provider === "groq") {
    return groq([{ role: "user", content: [ { type: "text", text: TRANSCRIBE_PROMPT }, { type: "image_url", image_url: { url: imageDataUrl } } ] }], 1200);
  }
  return gemini(process.env.GEMINI_API_KEY, [{ text: TRANSCRIBE_PROMPT }, { inlineData: splitDataUrl(imageDataUrl) }], 1200);
}


// ===== مراجعة الإجابة: بنبعت نفس الأسئلة تاني ونقارن الاجابات =====
// الـ Worker نظامه ثابت ومش بيقبل طلب "راجع"، فبنستخدم نداء تاني كاختبار اتفاق:
// لو الموديل طلع اجابة مختلفة، بنقول للتلميذ إن الاجابة مش مستقرة بدل ما نعرضها كأنها مؤكدة.
const norm = (v) => String(v || "")
  .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
  .replace(/[\u0623\u0625\u0622]/g, "\u0627")
  .replace(/\u0649/g, "\u064A")
  .replace(/\u0629/g, "\u0647")
  .replace(/[^\u0600-\u06FF0-9a-zA-Z]/g, "")
  .toLowerCase();


// ===== فحص القاعدة من غير موديل: بنتأكد إن نهاية الإجابة على قد القاعدة المطلوبة =====
const stripAr = (v) => String(v || "").replace(/[\u064B-\u0652\u0670\u0640]/g, "").replace(/\s+/g, "").trim();
function ruleCheck(question, answer) {
  const q = stripAr(question), a = stripAr(answer);
  if (!a) return "";
  if (/جمع\s*مذكر\s*سالم/.test(q)) {
    if (!/(ون|ين)$/.test(a)) return "الإجابة مش على القاعدة: جمع المذكر السالم لازم ينتهي بـ «ون» أو «ين».";
  }
  if (/جمع\s*مؤنث\s*سالم/.test(q)) {
    if (!/ات$/.test(a)) return "الإجابة مش على القاعدة: جمع المؤنث السالم لازم ينتهي بـ «ات».";
  }
  return "";
}

async function solveAgain(body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 40000);
  try {
    const r = await fetch(UPSTREAM + "/api/explain", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(body), signal: ctl.signal
    });
    const txt = await r.text();
    clearTimeout(timer);
    if (!r.ok) return null;
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { j = null; }
    return (j && Array.isArray(j.questions) && j.questions.length) ? j.questions : null;
  } catch (e) { clearTimeout(timer); return null; }
}

async function solveText(provider, userText) {
  if (provider === "groq") {
    return groq([{ role: "system", content: SYSTEM }, { role: "user", content: userText }], 1600);
  }
  return gemini(process.env.GEMINI_API_KEY, [{ text: userText }], 1600, SYSTEM);
}

// حدود بسيطة في الذاكرة: 5 أسئلة/جهاز/يوم (بتوقيت القاهرة) و4 في الدقيقة
const dayCounts = new Map();
const minCounts = new Map();

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const STATIC_OK = new Set(["index.html", "styles.css", "app.js", "sw.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]);

function send(res, status, obj) {
  const b = JSON.stringify(obj);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
  res.end(b);
}

function readBody(req, limit = 9 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", (c) => { n += c.length; if (n > limit) { reject(new Error("toolarge")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET, OPTIONS" });
    return res.end();
  }
  if (url.pathname === "/api/health") return send(res, 200, { ok: true, day: cairoDay(), model: MODEL, provider: "workers-ai-rest" });

  if (url.pathname === "/api/explain" || url.pathname === "/api/ask") {
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method" });
    let raw, body;
    try { raw = await readBody(req); body = JSON.parse(raw); } catch (e) { return send(res, 400, { ok: false, error: "badjson" }); }

    // مزودين مجانيين (Groq أو Gemini) — قراية الورقة الأول، وبعدين حل النص
    const PROVIDER = process.env.GROQ_API_KEY ? "groq" : (process.env.GEMINI_API_KEY ? "gemini" : null);
    if (PROVIDER) {
      const dev = String(body.deviceId || "").slice(0, 64);
      if (!dev) return send(res, 400, { ok: false, error: "nodevice" });
      if (!body.image && !(body.text && String(body.text).trim())) return send(res, 400, { ok: false, error: "noinput" });
      try {
        let questionText = String(body.text || "").trim();
        if (body.image) {
          const t = String(await transcribe(PROVIDER, body.image) || "").trim();
          if (!t || /UNREADABLE/i.test(t) || t.length < 3) return send(res, 422, { ok: false, error: "unreadable" });
          questionText = (questionText ? questionText + "\n\n" : "") + "نص الورقة زي ما هو مكتوب فيها:\n" + t;
        }
        const bits = [questionText];
        if (body.grade) bits.push("الصف: " + body.grade);
        if (body.subject) bits.push("المادة: " + body.subject);
        bits.push("رد بالـ JSON بس بالشكل المطلوب، ومفيش أي كلام بره الـ JSON.");
        const out = await solveText(PROVIDER, bits.join("\n"));
        const parsed = normalize(extractJson(out));
        if (!parsed) return send(res, 502, { ok: false, error: "unparsed" });
        if (parsed.error) return send(res, 422, { ok: false, error: "unreadable" });
        return send(res, 200, { ok: true, subject: parsed.subject, count: parsed.count, questions: parsed.questions, remaining: null, limit: null, day: cairoDay(), engine: PROVIDER });
      } catch (e) {
        return send(res, 502, { ok: false, error: "upstream", detail: String(e.message || e).slice(0, 200) });
      }
    }

    try { JSON.parse(raw); } catch (e) { return send(res, 400, { ok: false, error: "badjson" }); }

    // الذكاء الاصطناعي في الـ Worker (المفتاح هناك)، وهنا الواجهة بس عشان تبقى متاحة في مصر
    // بنطلب من الموديل يقول القاعدة اللي بيحكم بيها السؤال، عشان التلميذ يشوفها قبل الإجابة
    const RULE_HINT = "\n\nوقبل ما تحل، اكتب في أول خطوة القاعدة اللي بتحكم السؤال في سطر واحد (مثال: جمع مذكر سالم يعني بزيادة ون أو ين).";
    let sendBody = body;
    try {
      sendBody = Object.assign({}, body);
      sendBody.text = String(body.text || "") + RULE_HINT;
    } catch (e) { sendBody = body; }
    const rawOut = JSON.stringify(sendBody);

    // الـ Worker المجاني بيرد متأخر أو بيفشل أحيانا، فبنعيد المحاولة بفاصل قصير قبل ما نطلع خطأ للتلميذ
    const ATTEMPTS = [
      { timeout: 55000, wait: 0 },
      { timeout: 28000, wait: 1500 }
    ];
    let lastStatus = 0, lastErr = "", lastWasTimeout = false;
    for (let i = 0; i < ATTEMPTS.length; i++) {
      const a = ATTEMPTS[i];
      if (a.wait) await new Promise((r) => setTimeout(r, a.wait));
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), a.timeout);
      try {
        const t0 = Date.now();
        const r = await fetch(UPSTREAM + "/api/explain", { method: "POST", headers: { "content-type": "application/json" }, body: rawOut, signal: ctl.signal });
        const txt = await r.text();
        const solveMs = Date.now() - t0;
        clearTimeout(timer);
        lastStatus = r.status;
        if (r.ok) {
          let out = txt, payload = null;
          try { payload = JSON.parse(txt); } catch (e) { payload = null; }
          if (payload && payload.ok && Array.isArray(payload.questions) && process.env.VERIFY === "1" && solveMs <= 60000) {
            const again = await solveAgain(JSON.parse(rawOut));
            if (again) {
              let disputed = 0;
              payload.questions = payload.questions.map((q, i) => {
                const a = norm(q.answer), b2 = again[i] ? norm(again[i].answer) : a;
                const out2 = Object.assign({}, q);
                if (a && b2 && a !== b2) { out2.disputed = true; disputed++; }
                return out2;
              });
              payload.checked = true;
              payload.disputed = disputed;
            } else {
              payload.checked = false;
            }
            out = JSON.stringify(payload);
          }
          if (payload && payload.ok && Array.isArray(payload.questions)) {
            let warned = 0;
            payload.questions = payload.questions.map((q) => {
              const w = ruleCheck(q.question, q.answer);
              if (!w) return q;
              warned++;
              return Object.assign({}, q, { ruleWarn: w });
            });
            if (warned) payload.ruleWarned = warned;
            out = JSON.stringify(payload);
          }
          res.writeHead(r.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
          return res.end(out);
        }
        if (r.status !== 429 && r.status < 500) {
          res.writeHead(r.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
          return res.end(txt);
        }
        lastErr = txt.slice(0, 200);
      } catch (e) {
        clearTimeout(timer);
        lastWasTimeout = !!(e && (e.name === "AbortError" || /abort/i.test(String(e.message))));
        lastErr = String((e && e.message) || e).slice(0, 200);
      }
    }
    console.log("upstream failed after retries", lastStatus, lastWasTimeout, lastErr);
    return send(res, lastWasTimeout ? 504 : 502, { ok: false, error: lastWasTimeout ? "timeout" : "upstream", status: lastStatus });
  }

  // ملفات التطبيق
  const name = decodeURIComponent(url.pathname.replace(/^\/+/, "")) || "index.html";
  if (!STATIC_OK.has(name)) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); return res.end("مش موجود"); }
  const file = path.join(__dirname, name);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("مش موجود"); }
    const type = TYPES[path.extname(name)] || "application/octet-stream";
    const cache = name === "index.html" || name === "sw.js" ? "no-cache" : "public, max-age=86400";
    res.writeHead(200, { "content-type": type, "cache-control": cache });
    res.end(buf);
  });
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log("listening on " + PORT));
