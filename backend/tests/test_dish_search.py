"""The dish is the product, so these are the tests that matter.

Three things are covered here. Drinks must never be returned as a main course,
which was a real bug found on the live site. Distance has to be right, because
sorting by it is now the reason someone picks one restaurant over another. And
every dish row has to carry its own restaurant, since that is what makes a
single result shareable as a link.
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

# main.py reads these at import time and never makes a network call in these
# tests, so dummy values are enough.
os.environ.setdefault("OPENAI_API_KEY", "sk-test-dummy")
os.environ.setdefault("SUPABASE_URL", "https://test.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "test-dummy")

import main
from main import haversine_km, matches_dish_type, _restaurant_context


# ─── Drinks are never mains ───

DRINKS_THAT_WERE_SERVED_AS_MAINS = [
    ({"name": "Van Gogh Double Espresso -", "category": "Food"}, "espresso under a food category"),
    ({"name": "Johnny Walker Black", "category": "Scotch & Whiskey"}, "brand name, spirit in the category"),
    ({"name": "Hendricks", "category": "Drink"}, "brand name, generic drink category"),
    ({"name": "Corona Cero 0.0", "category": "Non-Alcoholic Beer"}, "non alcoholic beer"),
    ({"name": "Gin Gin Mule", "category": "Food"}, "spirit in the name, food category"),
    ({"name": "Espresso Martini", "category": "Cocktails"}, "cocktail"),
]

REAL_FOOD = [
    ({"name": "Almond Chicken (Soo Gai)", "category": "Chicken"}, "a plain main"),
    ({"name": "Spicy Miso Ramen", "category": "Food"}, "a noodle main"),
    ({"name": "Peppered Assorted Meats", "category": "Food"}, "a generic food category"),
]

# "chai" and "matcha" are deliberately absent from the keyword lists, because
# they name cakes as often as they name drinks. Dropping a chai cheesecake out
# of the food index would be a worse bug than the one being fixed.
FOOD_THAT_SOUNDS_LIKE_A_DRINK = [
    ({"name": "Chai Spiced Cheesecake", "category": "Dessert"}, "chai names a cake too"),
    ({"name": "Matcha Tiramisu", "category": "Dessert"}, "matcha names a cake too"),
]


@pytest.mark.parametrize("dish,why", DRINKS_THAT_WERE_SERVED_AS_MAINS)
def test_drinks_are_never_mains(dish, why):
    assert matches_dish_type(dish, "main") is False, f"{dish['name']} came back as a main ({why})"


@pytest.mark.parametrize("dish,why", REAL_FOOD)
def test_real_food_still_counts_as_a_main(dish, why):
    assert matches_dish_type(dish, "main") is True, f"{dish['name']} stopped being a main ({why})"


@pytest.mark.parametrize("dish,why", FOOD_THAT_SOUNDS_LIKE_A_DRINK)
def test_desserts_named_after_drinks_survive(dish, why):
    assert matches_dish_type(dish, "dessert") is True, f"{dish['name']} was dropped as a drink ({why})"


def test_a_drink_still_resolves_as_a_drink():
    assert matches_dish_type({"name": "Van Gogh Double Espresso -", "category": "Food"}, "drink") is True


# ─── Distance ───

# Real Calgary coordinates, so a wrong formula shows up as a wrong number of
# kilometres rather than a plausible looking float.
DOWNTOWN = (51.0447, -114.0719)
UNIVERSITY_OF_CALGARY = (51.0786, -114.1319)


def test_distance_to_self_is_zero():
    assert haversine_km(*DOWNTOWN, *DOWNTOWN) == pytest.approx(0.0, abs=1e-9)


def test_downtown_to_campus_is_about_six_kilometres():
    d = haversine_km(*DOWNTOWN, *UNIVERSITY_OF_CALGARY)
    assert 5.0 < d < 7.0, f"expected roughly 6 km, got {d}"


def test_distance_is_symmetric():
    there = haversine_km(*DOWNTOWN, *UNIVERSITY_OF_CALGARY)
    back = haversine_km(*UNIVERSITY_OF_CALGARY, *DOWNTOWN)
    assert there == pytest.approx(back)


# ─── Every dish carries its own restaurant ───

def test_restaurant_context_carries_name_address_and_directions(monkeypatch):
    monkeypatch.setitem(main.NAME_MAPPING, "shiki-menya", "Shiki Menya")
    monkeypatch.setitem(
        main.PLACES_DATA,
        "shiki-menya",
        {"address": "1601 Centre St N", "lat": 51.0655, "lng": -114.0625},
    )

    ctx = _restaurant_context("shiki-menya")

    assert ctx["restaurant"] == "Shiki Menya"
    assert ctx["address"] == "1601 Centre St N"
    assert "google.com/maps/dir" in ctx["directions_url"]
    assert "51.0655,-114.0625" in ctx["directions_url"]


def test_restaurant_context_without_coordinates_has_no_directions(monkeypatch):
    monkeypatch.setitem(main.PLACES_DATA, "no-geo", {"address": "Somewhere"})
    ctx = _restaurant_context("no-geo")
    assert "directions_url" not in ctx


def test_restaurant_context_is_empty_for_a_missing_slug():
    assert _restaurant_context(None) == {}


# ─── Ask the kitchen ───

def test_chat_says_so_when_a_menu_is_missing(monkeypatch):
    """The honest fallback. Better to admit the gap than invent dishes."""
    from fastapi.testclient import TestClient

    monkeypatch.setattr(main, "MENU_INDEX", [])
    monkeypatch.setattr(main, "load_menu", lambda name: None)

    with TestClient(main.app) as c:
        r = c.post("/chat", json={"restaurant": "nowhere-cafe", "message": "what is good?"})

    assert r.status_code == 200
    assert "do not have" in r.json()["reply"]


def test_chat_history_is_capped(monkeypatch):
    """History comes from the client, so it has to be bounded server side."""
    from fastapi.testclient import TestClient

    sent = {}

    class FakeCompletions:
        def create(self, **kwargs):
            sent["messages"] = kwargs["messages"]
            class M: content = "It is mild."
            class C: message = M()
            class R: choices = [C()]
            return R()

    monkeypatch.setattr(main, "MENU_INDEX", [{"restaurant_slug": "x", "name": "Pho", "price": "12"}])
    monkeypatch.setattr(main, "load_menu", lambda name: [{"name": "Pho", "price": "12"}])
    monkeypatch.setattr(main.client, "chat", type("Chat", (), {"completions": FakeCompletions()})())

    history = [{"role": "user", "content": f"q{i}"} for i in range(30)]
    with TestClient(main.app) as c:
        r = c.post("/chat", json={"restaurant": "x", "message": "is it spicy?", "history": history})

    assert r.status_code == 200
    # system prompt, at most ten question and answer pairs, a reminder, the question
    assert len(sent["messages"]) <= 23


def test_menu_endpoint_returns_one_restaurants_dishes(monkeypatch):
    from fastapi.testclient import TestClient

    with TestClient(main.app) as c:
        # The startup event reloads the index and the name mapping from disk, so
        # fixtures have to be installed after the client has started.
        monkeypatch.setattr(main, "MENU_INDEX", [
            {"id": "a_0", "restaurant_slug": "a", "name": "Pho", "price": "12", "description": ""},
            {"id": "b_0", "restaurant_slug": "b", "name": "Ramen", "price": "16", "description": ""},
        ])
        monkeypatch.setitem(main.NAME_MAPPING, "a", "A Kitchen")
        r = c.get("/menu/a")
        missing = c.get("/menu/zzz")

    assert r.status_code == 200
    body = r.json()
    assert body["restaurant"] == "A Kitchen"
    assert [d["name"] for d in body["dishes"]] == ["Pho"]
    assert missing.status_code == 404


# ─── Every real match, cheapest first ───

from main import relevant_indices, query_terms


def _names(query, dishes, sims=None):
    sims = sims if sims is not None else [0.0] * len(dishes)
    return sorted(dishes[i]["name"] for i in relevant_indices(query, dishes, sims))


def test_every_burger_comes_back_not_a_top_25():
    dishes = [{"name": f"Burger {n}", "category": "Mains"} for n in range(300)]
    assert len(_names("burger", dishes)) == 300


def test_cheeseburger_counts_as_a_burger_and_pho_matches_its_accent():
    dishes = [
        {"name": "Double Cheeseburger", "category": "Food"},
        {"name": "Phở Tái", "category": "Soup"},
        {"name": "Caesar Salad", "category": "Salads"},
    ]
    assert _names("burger", dishes) == ["Double Cheeseburger"]
    assert _names("pho", dishes) == ["Phở Tái"]


def test_add_ons_and_drinks_stay_out_of_a_food_search():
    dishes = [
        {"name": "Butter Chicken", "category": "Curries"},
        {"name": "ADD SAUCE", "category": "Butter Chicken"},
        {"name": "Butter Chicken Sauce (450 ml)", "category": "Retail"},
        {"name": "Mango Lassi", "category": "Drinks"},
    ]
    assert _names("butter chicken", dishes) == ["Butter Chicken"]


def test_a_steak_section_is_not_read_as_tea():
    dishes = [{"name": "Ribeye", "category": "Steaks"}]
    assert _names("ribeye", dishes) == ["Ribeye"]


def test_a_close_embedding_counts_without_shared_words_but_a_far_one_does_not():
    dishes = [{"name": "Tonkotsu", "category": "Food"}, {"name": "Garlic Naan", "category": "Food"}]
    assert _names("ramen", dishes, sims=[0.70, 0.30]) == ["Tonkotsu"]


def test_filler_words_and_prices_are_not_required_in_the_dish():
    assert query_terms("spicy noodles under $18") == ["spicy", "noodle"]


def test_search_is_always_cheapest_first(monkeypatch):
    from fastapi.testclient import TestClient
    monkeypatch.setattr(main, "MENU_INDEX", [
        {"id": "a", "name": "Big Burger", "price": 19.0, "category": "Food", "restaurant_slug": None},
        {"id": "b", "name": "Small Burger", "price": 7.5, "category": "Food", "restaurant_slug": None},
        {"id": "c", "name": "Mystery Burger", "price": None, "category": "Food", "restaurant_slug": None},
        {"id": "d", "name": "Mid Burger", "price": "$12", "category": "Food", "restaurant_slug": None},
    ])
    monkeypatch.setattr(main, "MENU_EMBEDDINGS", None)
    for sort in (None, "relevance", "distance", "price"):
        body = TestClient(main.app).post("/search-dishes", json={"query": "burger", "sort": sort}).json()
        assert [d["id"] for d in body["dishes"]] == ["b", "d", "a", "c"]
        assert body["sort"] == "price"


# ─── A deploy shows up on the next visit ───

def test_the_page_is_revalidated_and_versioned_assets_are_cached():
    from fastapi.testclient import TestClient
    if not os.path.isfile(main.FRONT_INDEX):
        pytest.skip("no front page in this checkout")
    c = TestClient(main.app)
    page = c.get("/")
    assert page.headers["cache-control"] == "no-cache"
    assert c.get("/d/some-dish").headers["cache-control"] == "no-cache"
    assert "immutable" in c.get("/front/silent.css?v=1").headers["cache-control"]
    assert c.get("/front/silent.css").headers["cache-control"] == "no-cache"
    assert "immutable" in c.get("/front/fonts/limelight-400.woff2").headers["cache-control"]
    html = page.text
    assert "silent.css?v=" in html and "silent.js?v=" in html
    assert "Opening hours" not in html
