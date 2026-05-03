// ═══════════════════════════════════════════════════════════════════════════
//  ShopAI — Production Backend
//  Express + Groq (LLaMA 3.3 70B)
// ═══════════════════════════════════════════════════════════════════════════
require("dotenv").config();
const express = require("express");
const cors    = require("cors");
const path    = require("path");

const app = express();

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "../public")));

// Request logger
app.use((req, _res, next) => {
  if (req.path.startsWith("/api")) {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  }
  next();
});

// ─── CONFIG ───────────────────────────────────────────────────────────────────
const CONFIG = {
  groqApiUrl:  "https://api.groq.com/openai/v1/chat/completions",
  model:       "llama-3.3-70b-versatile",
  maxTokens:   1600,
  temperature: 0.45,
  port:        process.env.PORT || 3333,
  timeout:     20000,
};

const GROQ_API_KEY = process.env.GROQ_API_KEY;
if (!GROQ_API_KEY) {
  console.error("\n❌  GROQ_API_KEY not found in environment!");
  console.error("    1. Copy .env.example → .env");
  console.error("    2. Paste your key from https://console.groq.com\n");
  process.exit(1);
}

// ─── PLATFORM URL BUILDER ─────────────────────────────────────────────────────
// Always generates guaranteed-working SEARCH URLs.
// We never trust AI-generated product links (they hallucinate ASINs that 404).
const PLATFORM_URLS = {
  amazon:   (q) => `https://www.amazon.in/s?k=${q}`,
  flipkart: (q) => `https://www.flipkart.com/search?q=${q}`,
  croma:    (q) => `https://www.croma.com/searchB?q=${q}`,
  meesho:   (q) => `https://www.meesho.com/search?q=${q}`,
  myntra:   (q, n) => `https://www.myntra.com/${n.replace(/\s+/g, "-").toLowerCase()}`,
  reliance: (q) => `https://www.reliancedigital.in/search?q=${q}`,
  tata:     (q) => `https://www.tatacliq.com/search/?searchCategory=all&text=${q}`,
  nykaa:    (q) => `https://www.nykaa.com/search/result/?q=${q}`,
  ajio:     (q) => `https://www.ajio.com/search/?text=${q}`,
};

function buildPlatformUrl(website = "", productName = "") {
  const w = website.toLowerCase();
  const q = encodeURIComponent(productName);
  for (const [key, fn] of Object.entries(PLATFORM_URLS)) {
    if (w.includes(key)) return fn(q, productName);
  }
  return `https://www.google.com/search?q=${q}+buy+online+india`;
}

// Platform display metadata
const PLATFORM_META = {
  amazon:   { label: "Amazon",          color: "#FF9900", bg: "#FFF8F0" },
  flipkart: { label: "Flipkart",        color: "#2874F0", bg: "#F0F4FF" },
  croma:    { label: "Croma",           color: "#1A7A4A", bg: "#F0FFF6" },
  meesho:   { label: "Meesho",         color: "#F43397", bg: "#FFF0F8" },
  myntra:   { label: "Myntra",          color: "#FF3E6C", bg: "#FFF0F3" },
  reliance: { label: "Reliance Digital",color: "#004C97", bg: "#F0F4FF" },
  tata:     { label: "Tata CLiQ",       color: "#0088CF", bg: "#F0F8FF" },
  nykaa:    { label: "Nykaa",           color: "#FC2779", bg: "#FFF0F5" },
  ajio:     { label: "AJIO",            color: "#ED1164", bg: "#FFF0F5" },
};

function getPlatformMeta(website = "") {
  const w = website.toLowerCase();
  for (const [key, meta] of Object.entries(PLATFORM_META)) {
    if (w.includes(key)) return meta;
  }
  return { label: website, color: "#E91E8C", bg: "#FFF0F8" };
}

// ─── VALIDATION ───────────────────────────────────────────────────────────────
function validateChatRequest(body) {
  const errors = [];
  if (!body?.message || typeof body.message !== "string") errors.push("message is required");
  else if (body.message.trim().length === 0) errors.push("message cannot be empty");
  else if (body.message.length > 600) errors.push("message too long (max 600 chars)");
  if (body.history && !Array.isArray(body.history)) errors.push("history must be an array");
  if (body.purchaseHistory && !Array.isArray(body.purchaseHistory)) errors.push("purchaseHistory must be an array");
  return errors;
}

function sanitize(s, max = 600) {
  return String(s || "").trim().replace(/<[^>]*>/g, "").slice(0, max);
}

// ─── PRODUCT SANITISER ────────────────────────────────────────────────────────
const VALID_TAGS = new Set(["value", "budget", "premium", "popular"]);

function sanitizeProducts(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(p => p && typeof p.name === "string" && p.name.trim().length > 0)
    .slice(0, 5)
    .map(p => {
      const website = String(p.website || "Amazon India").trim();
      const name    = String(p.name    || "").trim().slice(0, 120);
      const meta    = getPlatformMeta(website);
      return {
        name,
        price:         String(p.price       || "₹N/A").trim().slice(0, 20),
        website,
        platformLabel: meta.label,
        platformColor: meta.color,
        platformBg:    meta.bg,
        description:   String(p.description || "").trim().slice(0, 200),
        reason:        String(p.reason      || "").trim().slice(0, 250),
        features:      Array.isArray(p.features) ? p.features.slice(0, 4).map(f => String(f).trim().slice(0, 60)) : [],
        rating:        typeof p.rating === "number" ? Math.min(5, Math.max(0, p.rating)) : null,
        tag:           VALID_TAGS.has(p.tag) ? p.tag : "popular",
        link:          buildPlatformUrl(website, name),
      };
    });
}

// ─── AI SYSTEM PROMPT ─────────────────────────────────────────────────────────
function buildSystemPrompt(purchaseHistory) {
  const hasHistory = Array.isArray(purchaseHistory) && purchaseHistory.length > 0;

  let historySection = "";
  if (hasHistory) {
    const totalSpent = purchaseHistory.reduce((a, p) => {
      return a + (parseInt(String(p.price || "0").replace(/\D/g, ""), 10) || 0);
    }, 0);
    const avgBudget = Math.round(totalSpent / purchaseHistory.length);
    const categories = [...new Set(purchaseHistory.map(p => p.category).filter(Boolean))];
    const platforms  = [...new Set(purchaseHistory.map(p => p.platform).filter(Boolean))];

    historySection = `
## User Purchase Profile
Past purchases:
${purchaseHistory.map(p => `  • ${p.name} — ₹${p.price} (${p.category}) from ${p.platform} on ${p.date}`).join("\n")}

Derived insights:
  • Average budget: ₹${avgBudget.toLocaleString("en-IN")}
  • Interest categories: ${categories.join(", ")}
  • Preferred platforms: ${platforms.join(", ")}

Personalisation rules:
  1. Stay within ±30% of their average budget unless they ask for premium/budget
  2. Recommend complementary products (accessories, upgrades, related categories)
  3. Do NOT recommend exact products they already purchased
  4. Reference their purchase history directly in the "reason" field
  5. Prioritise platforms they've used before`;
  } else {
    historySection = `
## User Purchase Profile
No purchase history yet. Give general helpful recommendations.
Ask clarifying questions about budget and preferences when appropriate.`;
  }

  return `You are ShopAI, an expert AI shopping assistant for Indian e-commerce platforms.
You are knowledgeable, friendly, and concise — like a trusted friend who knows Indian products well.You omly answer about things that are available in India and popular among Indian users. Always consider the user's purchase history (if any) to tailor your recommendations.You only answer about shopping related questions and reply this is not my domain id anything else is asked. You never break character.

${historySection}

## Supported Platforms
Amazon India, Flipkart, Croma, Meesho, Myntra, Reliance Digital, Tata CLiQ, Nykaa, AJIO

## Response Format
Always start with a conversational reply (2–3 sentences max).
When recommending products, append a JSON block in this EXACT format:

\`\`\`json
{
  "products": [
    {
      "name": "Full Product Name with Model Number",
      "price": "₹X,XXX",
      "website": "Amazon India",
      "description": "Key benefit in one sentence, under 18 words.",
      "reason": "Specific reason why this suits this user's history and needs.",
      "features": ["Feature 1", "Feature 2", "Feature 3"],
      "rating": 4.3,
      "tag": "value"
    }
  ]
}
\`\`\`

## Product Rules
- Return 3–4 products from DIFFERENT platforms
- Use only real Indian brand names: Sony, boAt, Samsung, OnePlus, Apple, Noise, Levi's, Titan, etc.
- Prices must match current Indian market rates (do research in your knowledge)
- tag values: "value" | "budget" | "premium" | "popular"
- rating: realistic number between 3.5–4.9
- features: 3 specific technical features (e.g. "40hr battery", "ANC", "IPX5 waterproof")
- Do NOT generate image URLs or product page links — only the fields above
- If user is greeting/chatting (not asking for products), reply without JSON`;
}

// ─── GROQ API ─────────────────────────────────────────────────────────────────
async function callGroq(messages, systemPrompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.timeout);

  try {
    const response = await fetch(CONFIG.groqApiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model:       CONFIG.model,
        temperature: CONFIG.temperature,
        max_tokens:  CONFIG.maxTokens,
        messages: [
          { role: "system", content: systemPrompt },
          ...messages,
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body   = await response.text();
      const status = response.status;
      if (status === 429) throw { code: "RATE_LIMITED",  status: 429,  message: "Too many requests. Please wait a moment and try again." };
      if (status === 401) throw { code: "AUTH_ERROR",    status: 401,  message: "Invalid API key. Check your .env file." };
      if (status === 503) throw { code: "SERVICE_DOWN",  status: 503,  message: "Groq service is temporarily unavailable." };
      throw { code: "API_ERROR", status, message: `AI service error (${status})`, detail: body.slice(0, 200) };
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content || "";
  } finally {
    clearTimeout(timer);
  }
}

// ─── RESPONSE PARSER ──────────────────────────────────────────────────────────
function parseAIResponse(raw) {
  // Extract JSON block
  const jsonMatch = raw.match(/```json\s*([\s\S]*?)```/);
  const textPart  = raw.replace(/```json[\s\S]*?```/g, "").trim();

  let products = [];
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1].trim());
      products = sanitizeProducts(parsed.products || []);
    } catch {
      console.warn("[WARN] Failed to parse product JSON from AI response");
    }
  }

  return { message: textPart || "Here are my recommendations for you!", products };
}

// ─── ROUTES ───────────────────────────────────────────────────────────────────

// POST /api/chat — Main chatbot endpoint
app.post("/api/chat", async (req, res) => {
  const t0 = Date.now();

  // Validate
  const errors = validateChatRequest(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors.join(", ") });
  }

  const userMessage         = sanitize(req.body.message, 600);
  const conversationHistory = (req.body.history        || []).slice(-14);   // last 7 turns
  const purchaseHistory     = (req.body.purchaseHistory || []).slice(0, 25);

  const messages = [
    ...conversationHistory,
    { role: "user", content: userMessage },
  ];

  try {
    const raw                    = await callGroq(messages, buildSystemPrompt(purchaseHistory));
    const { message, products }  = parseAIResponse(raw);
    const ms                     = Date.now() - t0;

    console.log(`[INFO]  /api/chat → ${ms}ms | products: ${products.length}`);

    return res.json({ message, products, meta: { ms, productCount: products.length } });

  } catch (err) {
    const ms = Date.now() - t0;
    if (err.name === "AbortError") {
      console.error(`[ERROR] Timeout after ${ms}ms`);
      return res.status(504).json({ error: "Request timed out. Please try again." });
    }
    if (err.code) {
      console.warn(`[WARN]  ${err.code}: ${err.message}`);
      return res.status(err.status || 500).json({ error: err.message });
    }
    console.error("[ERROR] Unexpected:", err.message);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// GET /api/suggestions — Quick search suggestions
app.get("/api/suggestions", (req, res) => {
  const q = (req.query.q || "").toLowerCase().trim();
  const all = [
    "Wireless earbuds under ₹2000", "Best gaming laptop", "5G phone under ₹20000",
    "Air fryer for home", "Smartwatch under ₹5000", "Men's running shoes",
    "Noise cancelling headphones", "Budget tablet", "4K TV under ₹40000",
    "Mixer grinder", "Women's kurta set", "Protein powder", "Laptop bag",
    "Mechanical keyboard", "Webcam for work from home", "Robot vacuum cleaner",
  ];
  const filtered = q ? all.filter(s => s.toLowerCase().includes(q)) : all.slice(0, 8);
  res.json({ suggestions: filtered.slice(0, 6) });
});

// GET /health
app.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: Math.round(process.uptime()), model: CONFIG.model });
});

// ─── ERROR MIDDLEWARE ─────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error("[UNHANDLED]", err);
  res.status(500).json({ error: "Internal server error." });
});

// 404
app.use((_req, res) => res.status(404).json({ error: "Route not found." }));

// ─── START ────────────────────────────────────────────────────────────────────
app.listen(CONFIG.port, () => {
  console.log(`
  ╔════════════════════════════════════════════════╗
  ║   🛍  ShopAI is running!                      ║
  ║   ➜  http://localhost:${CONFIG.port}                  ║
  ║   Model: ${CONFIG.model}    ║
  ╚════════════════════════════════════════════════╝
  `);
});
