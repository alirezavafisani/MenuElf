# MenuElf

Search the dish, not the restaurant. MenuElf lets anyone in Calgary type what they are craving, like "spicy noodles", and see every matching dish across the city with its price, cheapest first.

**Live at [menuelfapp.com](https://menuelfapp.com)**

On 8 December 2026 the live `/health` page reported 26,309 dishes from 555 Calgary restaurants with menus.

## The problem

Google Maps is very good at restaurants. It knows the hours, photos, reviews and directions. What it cannot do is search inside menus with prices. If you want butter chicken under $18, you open menus one by one.

So MenuElf owns only the dish. Everything about the restaurant itself goes back to Google Maps through a link on every result, so there is no rebuilt map and no stale copy of Google's data.

## What it does

- **Dish search.** Type a craving and get every dish that matches, cheapest first. A price slider narrows the list without a new search, and there are vegetarian, vegan and gluten free filters.
- **Menu chat.** Open a restaurant and ask about its menu. The answer only names dishes that are on that menu, with their real prices.
- **Near me.** Share your location and each result shows how far the kitchen is. The order stays cheapest first.
- **Just pick one.** A random dish, with an optional budget cap, for when you cannot decide.

## How it works

```mermaid
flowchart LR
    A[Restaurant websites] -->|scrape and extract dishes| B[Menu data, JSON]
    B -->|text-embedding-3-large| C[Dish vectors, NumPy]
    U[Search box] --> D[FastAPI]
    D -->|embed the query| C
    D -->|word match| B
    D --> R[Matches, cheapest first]
    R -->|deep link| G[Google Maps]
    U2[Menu chat] --> D2[FastAPI /chat]
    D2 -->|that menu plus counted price facts| M[GPT 4o mini]
```

**Search uses two nets.** A dish matches when every word of the query appears in its name or menu section, so "cheeseburger" finds burgers and "Phở" finds pho. It also matches when its vector sits close to the query's vector. Each dish is turned into 3,072 numbers with OpenAI's `text-embedding-3-large`, and the search compares them with cosine similarity in NumPy, in memory, with no vector database. Add ons and drinks stay out of food searches unless you ask for them. If the embedding call fails, the word match still works on its own.

**The chat gets the menu, and the math done for it.** Each chat sends GPT 4o mini that one restaurant's menu, up to 250 dishes, from the same index the search reads. Early on the model said $9.50 was the cheapest item and then said $2.95 for a drink two turns later. Cheapest and most expensive are not a language problem, so the code now counts them and the prompt tells the model to read those lines instead of working them out. If a restaurant has no menu loaded, the chat says so rather than guessing.

**Where the data comes from.** Menus come from the restaurants' own websites. Earlier batches were scraped with BeautifulSoup and GPT 4o mini pulled dishes out of the messy page text. Later batches copied prices exactly as printed, with prices spot checked against the saved menu text. Delivery apps were left out because their terms forbid copying. The data ships in the repo encrypted and is decrypted at build time.

**Limits on cost.** Search allows 120 requests per IP per hour and chat allows 30. A search query is cut at 200 characters.

**Privacy.** No accounts, no cookies, no third party analytics. Visits are counted with daily rotating IP hashes in a local SQLite file, see `backend/analytics.py`.

## Stack

| Part | What it uses |
|---|---|
| Back end | Python 3.12, FastAPI |
| Search | OpenAI `text-embedding-3-large`, NumPy cosine similarity, a word match |
| Chat | GPT 4o mini |
| Front end | Plain HTML and JavaScript served by FastAPI. An older React and TypeScript version still lives in `web/` |
| Hosting | Railway, multi stage Docker build |

## Run it

The menu data is encrypted, so a fresh clone runs the tests but cannot serve real searches without the key.

```bash
cd backend
pip install -r requirements.txt pytest
OPENAI_API_KEY=sk-test python -m pytest -q --ignore=tests/test_integration_real.py
```

With the data key you can run the full app.

```bash
cd backend
DATA_ENCRYPTION_KEY=... bash scripts/decrypt_data.sh
OPENAI_API_KEY=sk-... uvicorn main:app --reload
```

See `backend/.env.example` for the other settings.

## Testing and results

- 55 offline tests pass on a clean clone (checked 8 December 2026). They cover the dish search rules, the drink and add on filter, the counted menu facts and where the chat reads its menu from. The model is never called.
- `tests/test_integration_real.py` and `scripts/scenario_tests.py` run real searches and chats against the live site.
- What is missing is a scored search benchmark. There is no labelled set of queries with the right answers yet, so I cannot give a precision number, and I will not make one up.

## A bug worth telling

For a while the chat told people it could not see the menu, on a restaurant with 124 dishes in the index. The chat read each menu from a per restaurant file that was not on the server, so the prompt held the word `null` where the menu should be. A guard that was meant to catch empty menus checked the search index instead of the file, so it never fired. The fix was to make the chat read from the same index the search uses, so the two can never disagree, and a test now pins that down.

## How I built it

I built MenuElf by directing Claude Code. I decided what the product is and is not, wrote the specs, kept each change small, made the tests the referee, and read the changes before they went live. I did not type most of the code by hand, and I own every decision in it.

## What I learned

- The best product call was what to leave out. Handing hours, reviews and directions to Google Maps kept MenuElf small and kept it right.
- Do not ask a model to do arithmetic you can do in one line of code.
- When two features read the same data, make them read it from the same place.
- A search with no labelled test set is a search you cannot honestly score. That is the next thing to build.

## Status

Live and growing. Built by [Alireza Vafisani](https://alirezavafisani.com) in Calgary.
