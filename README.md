# MenuElf

**Find the dish, not the restaurant.**
Search 21,600 real menu items across 472 Calgary restaurants by what you're craving. Ask any menu a question. Built with FastAPI, React, OpenAI embeddings, and GPT-4o-mini.

[Live Demo](https://menuelfapp.com)

The idea: Google Maps already owns everything about the restaurant itself, the hours, photos, reviews and directions, and it does that better than any small app ever will. What it can't do is search structured menus with prices. So MenuElf owns the dish ("spicy chicken under $15, anywhere in Calgary") and hands everything else off to Google Maps with a deep link on every result. No rebuilt map, no stale copy of Google's data.

## What it does

1. **Semantic dish search.** Type what you're craving ("spicy chicken") and get every matching dish across all 472 Calgary restaurants, cheapest first, matched by meaning and by name.
2. **AI menu chat.** Open any restaurant, ask anything about its menu. The AI has the full menu in context and will never make up dishes that aren't there.
3. **Distance and directions.** Share your location and results show how far each kitchen is, while the list stays cheapest first. One tap opens the restaurant in Google Maps for hours, reviews and directions.
4. **Hungry mode.** Click one button, get a random dish. Re-roll until something feels right. Optional budget cap.
5. **Visual category tiles.** 12 food categories with real photos. Tap to explore.

## Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS |
| Backend | FastAPI, Python 3.12 |
| AI | OpenAI text-embedding-3-large (semantic search), GPT-4o-mini (chat) |
| Data | 21,600 menu items scraped from 472 Calgary restaurants, cleaned and embedded |
| Infra | Railway (Docker multi-stage build), Foursquare API (restaurant photos, scraped once), SQLite (privacy-preserving analytics) |

## How search works

Every dish is converted to a 3072-dimensional vector using OpenAI's embedding model. When a user searches, their query is embedded and compared against all dish vectors with cosine similarity. A dish counts as a match when its name or menu section holds every word of the query (so "cheeseburger" matches burger and "Phở" matches pho), or when its vector sits very close to the query. Add-ons and drinks stay out of food searches. Every match comes back, cheapest first, and a price slider on the page narrows them without another search.

## How the chat works

When a user opens a restaurant's chat, the full menu JSON is injected into the system prompt for GPT-4o-mini. The model is instructed to only recommend dishes that exist on the menu, include real prices, and never hallucinate. Rate limited to 30 messages per IP per hour.

## Privacy

MenuElf uses no cookies, no third-party analytics, no user accounts. Visitor counts use privacy-preserving daily-rotating IP hashes stored locally in SQLite. See `backend/analytics.py`.

## Local development

```bash
# Backend
cd backend
pip install -r requirements.txt
OPENAI_API_KEY=sk-... uvicorn main:app --reload

# Frontend
cd web
npm install
npm run dev
```

## Author

Built by [Alireza Vafisani](https://github.com/alirezavafisani), a CS student at the University of Calgary, because searching for Calgary restaurants shouldn't feel like homework.
