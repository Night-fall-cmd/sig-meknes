import os, httpx

key = os.environ.get("GEMINI_API_KEY", "")
model = os.environ.get("GEMINI_MODEL", "")
print("modele :", model, "| longueur de la cle :", len(key))

url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
r = httpx.post(url, headers={"x-goog-api-key": key}, timeout=30,
               json={"contents": [{"role": "user", "parts": [{"text": "Dis bonjour en une phrase."}]}]})
print(r.status_code)
print(r.text[:800])

if r.status_code == 404:
    print("--- modeles disponibles pour ta cle ---")
    l = httpx.get("https://generativelanguage.googleapis.com/v1beta/models",
                  headers={"x-goog-api-key": key}, timeout=30)
    for m in l.json().get("models", []):
        if "generateContent" in m.get("supportedGenerationMethods", []):
            print(m["name"])
