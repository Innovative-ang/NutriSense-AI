"""Curated Indian dishes and example nutrition per named serving."""

from __future__ import annotations

import re


# Meals, dish, serving, kcal, protein g, carbohydrate g, fat g, fiber g, iron mg,
# vitamin_c mg, vitamin_b12 ug, folate ug DFE, zinc mg, vitamin_a ug RAE, vitamin_e mg,
# calcium mg, magnesium mg, aliases.
# These recipe estimates are for browsing, planning, and diary logging. Ingredient proportions
# and nutrient values vary by recipe. They are not lab measurements or source-table records.
_FOODS = [
    ("Breakfast", "Vegetable poha", "1 bowl (180 g)", 250, 6, 43, 7, 4, 2.0, 12.0, 0.0, 32.0, 0.9, 65.0, 1.1, 28.0, 38.0, "pohe|aval upma|पोहा"),
    ("Breakfast", "Idli with sambar", "2 idlis + ½ cup sambar", 230, 8, 41, 4, 5, 1.9, 8.0, 0.0, 48.0, 1.0, 55.0, 0.6, 42.0, 46.0, "idly|idli sambhar|इडली"),
    ("Breakfast", "Vegetable upma", "1 bowl (180 g)", 245, 7, 39, 7, 4, 1.4, 9.0, 0.0, 36.0, 0.8, 60.0, 0.9, 26.0, 34.0, "rava upma|suji upma|उपमा"),
    ("Breakfast", "Moong dal chilla", "2 chillas", 260, 15, 35, 7, 6, 2.5, 6.0, 0.0, 95.0, 1.5, 22.0, 1.2, 44.0, 72.0, "mung dal cheela|pudla|मूंग दाल चीला"),
    ("Breakfast", "Besan chilla", "2 chillas", 275, 13, 35, 9, 6, 2.8, 5.0, 0.0, 110.0, 1.6, 18.0, 1.4, 38.0, 78.0, "besan cheela|gram flour pancake|बेसन चीला"),
    ("Breakfast", "Masala dosa", "1 medium dosa", 290, 7, 47, 8, 4, 1.6, 10.0, 0.0, 40.0, 0.9, 12.0, 0.8, 24.0, 42.0, "masala dosai|potato dosa|मसाला डोसा"),
    ("Breakfast", "Vegetable dalia", "1 bowl (200 g)", 220, 7, 40, 5, 6, 1.7, 9.0, 0.0, 34.0, 1.3, 75.0, 0.8, 30.0, 58.0, "daliya|broken wheat porridge|दलिया"),
    ("Breakfast", "Ragi malt with milk", "1 glass (250 mL)", 200, 8, 30, 5, 3, 1.5, 1.0, 0.9, 22.0, 1.1, 48.0, 0.3, 290.0, 56.0, "nachni malt|finger millet|रागी"),
    ("Breakfast", "Egg bhurji with roti", "2 eggs + 1 roti", 325, 17, 29, 15, 4, 2.9, 7.0, 1.1, 58.0, 1.9, 165.0, 1.5, 72.0, 45.0, "anda bhurji|scrambled eggs|अंडा भुर्जी"),
    ("Breakfast", "Vegetable millet pongal", "1 bowl (220 g)", 265, 10, 42, 7, 6, 2.2, 6.0, 0.0, 52.0, 1.4, 65.0, 0.9, 32.0, 68.0, "millet moong pongal|thinai pongal|millet ven pongal|मिलेट पोंगल"),
    ("Breakfast", "Vegetable uttapam", "1 medium uttapam", 250, 7, 40, 7, 4, 1.4, 11.0, 0.0, 38.0, 0.8, 45.0, 0.8, 28.0, 36.0, "uthappam|uttappa|उत्तपम"),
    ("Lunch", "Rajma chawal", "1 bowl rajma + ¾ cup rice", 395, 16, 67, 7, 12, 4.0, 5.0, 0.0, 145.0, 2.2, 16.0, 0.9, 68.0, 96.0, "rajma rice|kidney beans|राजमा चावल"),
    ("Lunch", "Chana masala with roti", "1 bowl chana + 1 roti", 380, 16, 60, 9, 12, 4.0, 9.0, 0.0, 155.0, 2.4, 22.0, 1.3, 74.0, 92.0, "chole roti|chickpea curry|छोले"),
    ("Lunch", "Dal tadka with jeera rice", "1 bowl dal + ¾ cup rice", 375, 15, 61, 8, 9, 3.0, 4.0, 0.0, 118.0, 1.8, 18.0, 1.0, 42.0, 74.0, "dal chawal|dahl rice|lentils|दाल चावल"),
    ("Lunch", "Palak paneer with roti", "1 bowl curry + 1 roti", 410, 19, 36, 21, 7, 4.1, 18.0, 0.6, 132.0, 2.3, 390.0, 2.1, 295.0, 98.0, "spinach paneer|palak panir|पालक पनीर"),
    ("Lunch", "Vegetable sambar rice", "1 bowl (280 g)", 310, 11, 55, 6, 7, 2.3, 12.0, 0.0, 72.0, 1.3, 95.0, 0.8, 52.0, 62.0, "sambhar sadam|sambar chawal"),
    ("Lunch", "Tandoori chicken with roti", "1 piece + 1 roti", 350, 33, 28, 11, 4, 2.6, 6.0, 0.7, 28.0, 2.6, 32.0, 1.0, 68.0, 64.0, "tandoori murgh|chicken roti|तंदूरी चिकन"),
    ("Lunch", "Lauki chana dal with roti", "1 bowl dal + 1 roti", 320, 13, 50, 8, 10, 3.2, 8.0, 0.0, 108.0, 1.7, 18.0, 1.0, 56.0, 76.0, "bottle gourd dal|dudhi chana dal|लौकी"),
    ("Lunch", "Soya chunk pulao", "1 bowl (250 g)", 375, 21, 55, 8, 7, 4.6, 6.0, 0.0, 82.0, 2.1, 42.0, 1.1, 125.0, 94.0, "soy pulao|soya chunks rice|सोया पुलाव"),
    ("Lunch", "Chana dal with brown rice", "1 bowl dal + ¾ cup brown rice", 365, 15, 60, 8, 10, 3.3, 4.0, 0.0, 115.0, 2.1, 12.0, 1.1, 48.0, 98.0, "chana dal rice|brown rice dal|चना दाल"),
    ("Lunch", "Bajra roti with mixed dal", "1 bajra roti + 1 bowl dal", 350, 15, 53, 8, 12, 4.5, 4.0, 0.0, 112.0, 2.5, 18.0, 1.2, 54.0, 118.0, "pearl millet roti|panchmel dal|बाजरा रोटी"),
    ("Lunch", "Kadhi chawal", "1 bowl kadhi + ¾ cup rice", 330, 10, 54, 8, 4, 1.6, 2.0, 0.6, 56.0, 1.2, 42.0, 0.7, 165.0, 48.0, "kadi chawal|punjabi kadhi|कढ़ी"),
    ("Dinner", "Moong dal khichdi", "1 bowl (250 g)", 315, 13, 50, 7, 7, 2.4, 3.0, 0.0, 92.0, 1.5, 14.0, 0.8, 38.0, 68.0, "mug dal khichri|khichdi|खिचड़ी"),
    ("Dinner", "Methi dal with phulka", "1 bowl dal + 1 phulka", 330, 15, 48, 8, 10, 4.0, 14.0, 0.0, 114.0, 1.9, 115.0, 1.2, 92.0, 84.0, "fenugreek dal|methi dal roti|मेथी दाल"),
    ("Dinner", "Paneer tikka with salad", "1 plate (180 g)", 360, 22, 16, 23, 4, 1.8, 28.0, 0.9, 34.0, 2.4, 125.0, 1.4, 340.0, 52.0, "grilled paneer|पनीर टिक्का"),
    ("Dinner", "Chicken curry with rice", "1 bowl curry + ¾ cup rice", 420, 30, 47, 12, 4, 2.2, 8.0, 0.6, 26.0, 2.3, 35.0, 1.1, 36.0, 58.0, "murgh curry|chicken chawal|चिकन करी"),
    ("Dinner", "Fish curry with rice", "1 bowl curry + ¾ cup rice", 405, 27, 48, 12, 4, 2.0, 7.0, 3.4, 24.0, 1.4, 58.0, 1.6, 54.0, 68.0, "machhi curry|macher jhol|मछली करी"),
    ("Dinner", "Tofu bhurji with phulka", "1 bowl + 1 phulka", 320, 18, 33, 13, 7, 4.2, 12.0, 0.0, 52.0, 2.0, 28.0, 1.4, 260.0, 88.0, "tofu scramble|टोफू भुर्जी"),
    ("Dinner", "Masoor dal with roti", "1 bowl dal + 1 roti", 335, 17, 51, 7, 11, 4.2, 4.0, 0.0, 140.0, 2.1, 14.0, 0.9, 44.0, 78.0, "red lentil dal|masur dhal|मसूर दाल"),
    ("Dinner", "Egg curry with roti", "2 eggs + 1 roti", 375, 19, 32, 18, 5, 3.2, 8.0, 1.1, 62.0, 2.0, 175.0, 1.8, 78.0, 48.0, "anda curry|अंडा करी"),
    ("Dinner", "Kala chana curry with roti", "1 bowl curry + 1 roti", 385, 17, 57, 10, 13, 4.2, 7.0, 0.0, 148.0, 2.5, 20.0, 1.3, 72.0, 96.0, "black chickpea curry|kale chane|काला चना"),
    ("Dinner", "Methi soya curry with roti", "1 bowl curry + 1 roti", 325, 23, 42, 8, 10, 4.4, 15.0, 0.0, 88.0, 2.2, 110.0, 1.2, 155.0, 98.0, "soy methi curry|soya chunks curry|मेथी सोया"),
    ("Dinner", "Vegetable jowar roti thali", "1 roti + 1 bowl sabzi", 310, 9, 51, 9, 9, 2.7, 16.0, 0.0, 54.0, 1.5, 115.0, 1.3, 48.0, 92.0, "jowar bhakri|sorghum roti|ज्वार रोटी"),
    ("Snacks", "Roasted chana", "1 handful (30 g)", 115, 6, 18, 2, 5, 1.4, 0.5, 0.0, 54.0, 0.9, 1.0, 0.4, 24.0, 42.0, "bhuna chana|roasted gram|भुना चना"),
    ("Snacks", "Sprouted moong chaat", "1 bowl (150 g)", 150, 9, 24, 3, 6, 2.0, 22.0, 0.0, 98.0, 1.2, 24.0, 0.5, 38.0, 64.0, "mung sprouts|ankurit moong|स्प्राउट्स"),
    ("Snacks", "Dhokla", "3 small pieces", 180, 7, 25, 6, 3, 1.3, 2.0, 0.0, 46.0, 0.8, 10.0, 0.8, 32.0, 36.0, "khaman|खमण|ढोकला"),
    ("Snacks", "Roasted makhana", "1 small bowl (30 g)", 135, 3, 22, 4, 2, 0.7, 0.0, 0.0, 12.0, 0.6, 0.0, 0.3, 22.0, 48.0, "fox nuts|phool makhana|मखाना"),
    ("Snacks", "Plain curd with banana", "150 g curd + 1 banana", 190, 7, 35, 4, 3, 0.4, 10.0, 0.8, 32.0, 1.0, 42.0, 0.2, 210.0, 50.0, "dahi kela|yogurt banana|दही केला"),
    ("Snacks", "Unsalted roasted peanuts", "1 small handful (25 g)", 145, 6, 5, 12, 2, 0.6, 0.0, 0.0, 36.0, 0.8, 0.0, 2.1, 18.0, 44.0, "plain roasted peanuts|bhuni moongfali|भुनी मूंगफली"),
    ("Snacks", "Sattu drink", "1 glass (30 g sattu)", 120, 7, 18, 2, 4, 1.4, 6.0, 0.0, 52.0, 0.9, 1.0, 0.4, 22.0, 40.0, "sattu sharbat|roasted gram flour|सत्तू"),
    ("Snacks", "Corn chaat", "1 bowl (150 g)", 160, 5, 30, 3, 4, 0.9, 18.0, 0.0, 48.0, 0.7, 38.0, 0.4, 18.0, 42.0, "bhutta chaat|sweet corn|भुट्टा"),
    ("Snacks", "Vegetable paneer sandwich", "1 sandwich", 295, 15, 32, 12, 5, 2.1, 18.0, 0.5, 38.0, 1.6, 85.0, 1.0, 215.0, 44.0, "paneer toast|पनीर सैंडविच"),
    ("Snacks", "Guava with roasted peanuts", "1 guava (140 g) + 15 g peanuts", 180, 7, 23, 9, 9, 0.8, 220.0, 0.0, 72.0, 0.8, 44.0, 1.8, 32.0, 52.0, "amrood|peru with peanuts|अमरूद"),
    ("Snacks", "Sesame jaggery ladoo", "1 ladoo (30 g)", 140, 3, 18, 6, 2, 1.8, 0.0, 0.0, 16.0, 1.2, 0.0, 0.5, 165.0, 58.0, "til gud laddu|til laddoo|तिल गुड़ लड्डू"),
    ("Snacks", "Masala peanuts", "1 small handful (25 g)", 150, 6, 6, 12, 2, 1.0, 0.5, 0.0, 36.0, 0.8, 2.0, 2.1, 20.0, 45.0, "singdana|mufali|moongfali|मूंगफली"),
]


def _entries() -> list[dict]:
    entries = []
    for (
        meal, name, portion, kcal, protein, carbs, fat, fiber, iron,
        vitamin_c, vitamin_b12, folate, zinc, vitamin_a, vitamin_e, calcium, magnesium, aliases,
    ) in _FOODS:
        # Vitamin D in standard unfortified home dishes is generally very low/unverified;
        # keep vitamin_d unrecorded unless a fortified/fish dish provides a reference estimate.
        vitamin_d = 6.5 if name == "Fish curry with rice" else (1.5 if name in {"Egg bhurji with roti", "Egg curry with roti"} else None)
        recorded = [
            "calories", "protein", "carbs", "fat", "fiber", "iron",
            "vitamin_c", "vitamin_b12", "folate", "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium",
        ]
        if vitamin_d is not None:
            recorded.append("vitamin_d")
        entries.append({
            "source": "indian-curated", "source_id": _normalize(name).replace(" ", "-"),
            "name": name, "food_name": name, "category": meal, "portion": portion,
            "calories": kcal, "protein": protein, "carbs": carbs, "fat": fat, "fiber": fiber,
            "iron": iron, "vitamin_d": vitamin_d, "vitamin_c": vitamin_c, "vitamin_b12": vitamin_b12,
            "folate": folate, "zinc": zinc, "vitamin_a": vitamin_a, "vitamin_e": vitamin_e,
            "calcium": calcium, "magnesium": magnesium,
            "aliases": aliases.split("|"),
            "recorded_nutrients": recorded,
        })
    return entries


def _normalize(value: str) -> str:
    return " ".join(re.sub(r"[^\w\u0900-\u097f]+", " ", value.casefold()).split())


def _public(food: dict) -> dict:
    return {key: value for key, value in food.items() if key != "aliases"}


def indian_food_recommendations() -> dict[str, list[dict]]:
    entries = _entries()
    groups = {meal: [_public(food) for food in entries if food["category"] == meal][:10]
              for meal in ("Breakfast", "Lunch", "Dinner", "Snacks")}
    balanced_picks = ("Vegetable poha", "Idli with sambar", "Moong dal chilla",
                      "Rajma chawal", "Palak paneer with roti", "Chana masala with roti",
                      "Moong dal khichdi", "Masoor dal with roti", "Sprouted moong chaat", "Roasted chana")
    by_name = {entry["name"]: entry for entry in entries}
    groups["All meals"] = [_public(by_name[name]) for name in balanced_picks]
    for category, nutrient in (
        ("Iron", "iron"), ("Protein", "protein"), ("Vitamin B12", "vitamin_b12"),
        ("Folate", "folate"), ("Zinc", "zinc"), ("Calcium", "calcium"),
        ("Vitamin A", "vitamin_a"), ("Vitamin C", "vitamin_c"),
    ):
        groups[category] = [_public(food) for food in sorted(entries, key=lambda item: -(item[nutrient] or 0))[:10]]
    return groups


def search_indian_foods(query: str) -> list[dict]:
    term = _normalize(query)
    if not term:
        return []
    words = term.split()

    def rank(food: dict) -> int:
        terms = [_normalize(value) for value in [food["name"], *food["aliases"]]]
        if term in terms:
            return 3
        if any(term in candidate for candidate in terms):
            return 2
        if all(any(word in candidate for candidate in terms) for word in words):
            return 1
        return 0

    ranked = [(rank(food), food) for food in _entries()]
    return [_public(food) for score, food in sorted(ranked, key=lambda entry: -entry[0]) if score][:15]


# Planning uses named recipe variants with explicitly classified ingredients.
# Tags describe the recipe itself and cannot account for kitchen cross-contact.
_PLANNING_RECIPES = {
    "Vegetable poha": ("rice, carrot, peas, onion, mustard, lemon", "rice carrot mustard"),
    "Idli with sambar": ("rice, urad dal, toor dal, carrot, tamarind, mustard", "rice lentils carrot mustard"),
    "Vegetable upma": ("wheat semolina, carrot, peas, onion, mustard", "wheat carrot mustard"),
    "Moong dal chilla": ("moong dal, onion, coriander, cumin", "lentils"),
    "Besan chilla": ("besan, onion, coriander, cumin", "chickpea"),
    "Masala dosa": ("rice, urad dal, potato, onion, mustard", "rice lentils mustard"),
    "Vegetable dalia": ("cracked wheat, carrot, peas, onion, cumin", "wheat carrot"),
    "Ragi malt with milk": ("ragi, milk, cardamom", "milk"),
    "Egg bhurji with roti": ("egg, wheat roti, onion, tomato, cumin", "egg wheat"),
    "Vegetable millet pongal": ("millet, moong dal, carrot, cumin, oil", "lentils carrot"),
    "Rajma chawal": ("kidney beans, rice, onion, tomato, cumin", "lentils rice"),
    "Chana masala with roti": ("chickpeas, wheat roti, onion, tomato, cumin", "chickpea wheat"),
    "Dal tadka with jeera rice": ("toor dal, rice, cumin, garlic, oil", "lentils rice"),
    "Palak paneer with roti": ("spinach, paneer, wheat roti, onion, cumin", "milk wheat"),
    "Vegetable sambar rice": ("rice, toor dal, carrot, tamarind, mustard", "rice lentils carrot mustard"),
    "Tandoori chicken with roti": ("chicken, curd, wheat roti, lemon, spices", "chicken milk wheat"),
    "Lauki chana dal with roti": ("bottle gourd, chana dal, wheat roti, cumin", "chickpea wheat"),
    "Soya chunk pulao": ("soy chunks, rice, onion, peas, cumin", "soy rice"),
    "Chana dal with brown rice": ("chana dal, brown rice, onion, cumin", "chickpea rice"),
    "Bajra roti with mixed dal": ("bajra, masoor dal, moong dal, cumin", "lentils"),
    "Kadhi chawal": ("curd, besan, rice, turmeric, mustard", "milk chickpea rice mustard"),
    "Moong dal khichdi": ("moong dal, rice, cumin, turmeric, oil", "lentils rice"),
    "Methi dal with phulka": ("methi, toor dal, wheat phulka, garlic, cumin", "lentils wheat"),
    "Paneer tikka with salad": ("paneer, curd, capsicum, cucumber, lemon", "milk capsicum"),
    "Chicken curry with rice": ("chicken, rice, tomato, onion, cumin", "chicken rice"),
    "Fish curry with rice": ("fish, rice, tomato, onion, turmeric", "fish rice"),
    "Tofu bhurji with phulka": ("soy tofu, wheat phulka, onion, tomato, cumin", "soy wheat"),
    "Masoor dal with roti": ("masoor dal, wheat roti, onion, cumin", "lentils wheat"),
    "Egg curry with roti": ("egg, wheat roti, tomato, onion, cumin", "egg wheat"),
    "Kala chana curry with roti": ("black chickpea, wheat roti, onion, cumin", "chickpea wheat"),
    "Methi soya curry with roti": ("soy chunks, methi, wheat roti, tomato, cumin", "soy wheat"),
    "Vegetable jowar roti thali": ("jowar, carrot, potato, peas, cumin", "carrot"),
    "Roasted chana": ("roasted chickpeas", "chickpea"),
    "Sprouted moong chaat": ("cooked sprouted moong, cucumber, onion, lemon", "lentils"),
    "Roasted makhana": ("makhana, oil, cumin", ""),
    "Plain curd with banana": ("curd, banana", "milk"),
    "Unsalted roasted peanuts": ("peanuts", "peanut"),
    "Sattu drink": ("roasted chana flour, water, lemon, cumin", "chickpea"),
    "Corn chaat": ("corn, cucumber, tomato, lemon", ""),
    "Guava with roasted peanuts": ("guava, peanuts", "peanut"),
}


def indian_planning_foods() -> list[dict]:
    result = []
    for food in _entries():
        recipe = _PLANNING_RECIPES.get(food["name"])
        if recipe:
            ingredients, tags = recipe
            result.append({**_public(food), "recipe_ingredients": ingredients, "ingredients": tags.split()})
    return result
