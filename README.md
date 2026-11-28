# زرعی رہنما — AGRI-GUIDE

Hardware-free precision irrigation and crop advisory web application for Pakistani farmers, with full **English** and **Urdu (RTL)** support.

## Team Members
- **Ehsan Afzal**
- **Affan Javaid**
- **Ishmal Malik**
- **Mahnoor Irfan**

---

## Features
- **Zero-Sensor Field Analysis:** Estimates root-zone soil moisture, evapotranspiration (`ET₀`), and 48-hour rainfall outlook using live weather and soil data.
- **10 Supported Crops:** Wheat, Rice, Cotton, Sugarcane, Maize, Potato, Tomato, Onion, Chilli, and Citrus.
- **Interactive Map & GPS:** Leaflet satellite/street map with GPS support covering all regions of Pakistan — **Punjab, Sindh, KPK, Balochistan, Gilgit-Baltistan, Islamabad, and Kashmir**.
- **7-Day Weather Forecast:** Daily temperature, rain probability/volume, and `ET₀`.
- **Bilingual Advisory:** Instant switching between English and Urdu Nastaliq (`RTL`), with optional Gemini AI summaries and follow-up Q&A.

---

## Ports & Local URLs

| Service | Host & Port | URL |
| :--- | :--- | :--- |
| **Frontend (Static Web App)** | `127.0.0.1:5173` | http://127.0.0.1:5173 |
| **Backend API (FastAPI)** | `127.0.0.1:8000` | http://127.0.0.1:8000 |
| **Swagger API Docs** | `127.0.0.1:8000` | http://127.0.0.1:8000/docs |

---

## Running Locally

### 1. Start the Backend (Port `8000`)
```powershell
cd backend
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

### 2. Start the Frontend (Port `5173`)
```powershell
python -m http.server 5173 --directory frontend --bind 127.0.0.1
```

Then open **http://127.0.0.1:5173** in your browser.

---

## API Endpoints

Base URL (local): `http://127.0.0.1:8000` (or same-origin `/api` when deployed on Vercel).

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Service info (`service`, `docs`, `health`) |
| `GET` | `/api/health` | Backend health check, Gemini configuration status, and active database (`memory` or `supabase`) |
| `GET` | `/api/crops` | Returns the list of 10 supported crops with bilingual names and moisture thresholds |
| `POST` | `/api/analyze-farm` | Runs irrigation & soil analysis for a `crop_id`, `lat`, `lon`, and `session_id`; returns watering likelihood (`%`), hint level (`Hold` / `Light` / `Standard` / `Deep`), bilingual summaries, soil info, and 7-day forecast |
| `POST` | `/api/chat` | Answers follow-up farming questions (`question`, `language`, `analysis_id`, `session_id`) based on the saved field analysis |

### External APIs Used by Backend
- **Open-Meteo:** Root-zone soil moisture, soil temperature, `ET₀`, and 7-day weather forecast.
- **ISRIC SoilGrids:** Live topsoil texture and pH (with automatic regional fallback from `backend/config/regional_soil_fallback.json` if unavailable).
- **Google Gemini (Optional):** Generates natural-language English & Urdu summaries and chat answers when `GEMINI_API_KEY` is set (falls back to built-in bilingual summaries if unset).
- **OpenStreetMap Nominatim (Frontend):** Reverse geocoding for town/sector/area names from GPS or map coordinates.

---

## Environment Variables (Optional)

Create `backend/.env` (from `backend/.env.example`) or set in Vercel Project Settings:

```env
GEMINI_API_KEY=your_gemini_api_key
# GEMINI_MODEL=gemini-2.5-flash
# SUPABASE_URL=your_supabase_url
# SUPABASE_KEY=your_supabase_key
# CORS_ORIGINS=*
```

- Without `GEMINI_API_KEY`, the app serves static bilingual summaries.
- Without `SUPABASE_URL` and `SUPABASE_KEY`, the backend uses in-memory storage.

---

## Project Structure
```text
├── api/
│   └── index.py               # Vercel serverless entrypoint
├── backend/
│   ├── main.py                # FastAPI app & CORS setup
│   ├── requirements.txt       # Python dependencies
│   ├── .env.example           # Sample environment variables
│   ├── config/                # Crop & regional soil fallback JSONs
│   ├── db/                    # In-memory / Supabase repository & schema
│   ├── models/                # Pydantic request/response schemas
│   ├── routes/                # /api/* FastAPI router
│   └── services/              # Agronomic engine, Open-Meteo, SoilGrids, Gemini
├── frontend/
│   ├── index.html             # Main UI (Home, Dashboard, Weather Forecast)
│   ├── style.css              # Custom truck-art & responsive styles
│   ├── app.js                 # Map, GPS, region detection & API client
│   └── assets/                # Hero banner images
├── requirements.txt           # Root requirements for Vercel
└── vercel.json                # Vercel routing configuration
```

---

## Deploying to Vercel
1. Push this repository to GitHub.
2. Import the repository in **Vercel**.
3. *(Optional)* Add `GEMINI_API_KEY`, `SUPABASE_URL`, and `SUPABASE_KEY` in Vercel Environment Variables.
4. Deploy — Vercel serves `frontend/` statically and routes `/api/*` to `api/index.py`.
