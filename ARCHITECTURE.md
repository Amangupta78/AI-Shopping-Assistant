# ShopAI Architecture

## Project Overview

**ShopAI** is an AI-powered shopping chatbot that recommends products personalized to user taste across multiple Indian e-commerce platforms (Amazon, Flipkart, Croma, Meesho).

- **Version**: 2.0.0
- **Tech Stack**: Node.js, Express, Vanilla JS (Frontend)
- **AI Provider**: Groq (LLaMA 3.3 70B)

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLIENT (Browser)                         │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                    public/index.html                     │   │
│  │  - Chat UI (messages, input, suggestions)               │   │
│  │  - Product cards, platform links                         │   │
│  │  - CSS styling (Inter + Plus Jakarta Sans fonts)         │   │
│  └─────────────────────────────────────────────────────────┘   │
└────────────────────────────┬────────────────────────────────────┘
                             │ HTTP (JSON)
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                       SERVER (Node.js)                          │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                    server/index.js                       │   │
│  │  - Express.js web server                                 │   │
│  │  - CORS middleware                                       │   │
│  │  - Static file serving (public folder)                  │   │
│  │  - API route: POST /api/chat                            │   │
│  └─────────────────────────────────────────────────────────┘   │
│                             │                                   │
│                             ▼                                   │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                    Groq API (LLaMA 3.3)                 │   │
│  │  - Model: llama-3.3-70b-versatile                       │   │
│  │  - Max tokens: 1600                                      │   │
│  │  - Temperature: 0.45                                     │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

---

## Directory Structure

```
Shop AI/
├── package.json           # Project dependencies & scripts
├── README.md             # Project documentation
├── .env                  # Environment variables (GROQ_API_KEY)
├── public/
│   └── index.html        # Frontend (Chat UI)
└── server/
    └── index.js          # Backend (Express server)
```

---

## Key Components

### 1. Frontend (`public/index.html`)

| Component | Description |
|-----------|-------------|
| Chat Interface | Message list, user input, send button |
| Product Cards | Display AI-recommended products |
| Platform Links | Direct links to Amazon, Flipkart, Croma, Meesho |
| Design System | CSS custom properties (tokens) |

### 2. Backend (`server/index.js`)

| Component | Description |
|-----------|-------------|
| Express Server | Web server on port 3333 (default) |
| CORS Middleware | Cross-origin resource sharing |
| JSON Parser | 20kb payload limit |
| Static Files | Serves `public/` folder |
| Request Logger | Logs API requests with timestamps |

### 3. AI Integration

| Config | Value |
|--------|-------|
| Provider | Groq |
| Model | `llama-3.3-70b-versatile` |
| Endpoint | `https://api.groq.com/openai/v1/chat/completions` |
| Max Tokens | 1600 |
| Temperature | 0.45 |
| Timeout | 20 seconds |

---

## API Endpoints

### `POST /api/chat`

**Request:**
```json
{
  "message": "Suggest laptop for coding"
}
```

**Response:**
```json
{
  "reply": "AI-generated product recommendations...",
  "products": [
    { "name": "...", "price": "...", "platform": "..." }
  ]
}
```

---

## Platform URL Builder

The system generates reliable search URLs for Indian e-commerce platforms:

| Platform | URL Pattern |
|----------|-------------|
| Amazon | `https://www.amazon.in/s?k={query}` |
| Flipkart | `https://www.flipkart.com/search?q={query}` |
| Croma | `https://www.croma.com/searchB?q={query}` |
| Meesho | `https://www.meesho.com/search?q={query}` |

> **Note**: URLs are generated programmatically to avoid AI hallucinated product links.

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `GROQ_API_KEY` | Yes | Groq API key from [console.groq.com](https://console.groq.com) |
| `PORT` | No | Server port (default: 3333) |

---

## Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| `express` | ^4.18.2 | Web framework |
| `cors` | ^2.8.5 | CORS middleware |
| `dotenv` | ^16.0.0 | Environment variables |

---

## Getting Started

```bash
# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Add GROQ_API_KEY to .env

# Start server
npm start
```

Server runs at `http://localhost:3333`