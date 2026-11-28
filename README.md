# زرعی رہنما — AGRI-GUIDE

Hardware-free precision irrigation, soil estimation, and crop advisory web application built for Pakistani farmers, featuring full **English** and **Urdu (`RTL`)** support, zero login friction, and responsive mobile-first design.

---

## Core Idea & Problem Solved

Small and medium-scale farmers across Pakistan face rising irrigation costs, unpredictable rainfall, and tight canal **Warabandi** or expensive tubewell pumping schedules—yet physical soil-moisture sensor kits are often too costly, power-hungry, or impractical to maintain across every field plot.

**Agri-Guide (زرعی رہنما)** bridges this gap by combining open satellite/weather telemetry, regional soil estimates, and crop-specific agronomic thresholds into a fast, accessible interface. A farmer can drop a pin, use device GPS, or pick a location across Pakistan, choose a crop, and immediately get a clear watering need likelihood (`0–100%`), practical watering depth guidance (`Hold`, `Light`, `Standard`, or `Deep`), root-zone soil insights, and a 7-day weather & evapotranspiration (`ET₀`) outlook—without creating an account or buying field hardware.

---

## Team Members & Contributions

- **Ehsan Afzal**
- **Affan Javaid**
- **Ishmal Malik**
- **Mahnoor Irfan**

---

## Key Features & Functionalities

### 1. Multi-View Farmer Experience (Home, Dashboard & Weather Forecast)
- **Scrollable Home Page:** Dark agricultural-green visual theme paired with Pakistani farmland and truck-art framing, high-contrast typography, concise farmer-friendly explanations, and direct navigation into the **Dashboard** and **Weather Forecast**.
- **Interactive Crop & Field Dashboard:** Select any supported crop, adjust field coordinates on the map or via GPS, inspect watering likelihood (`0–100%`) and recommended depth action, and review root-zone soil moisture, soil temperature, soil texture, and pH.
- **Location-Specific 7-Day Weather Forecast:** Displays daily temperatures, rain probability and rainfall volume, and daily reference evapotranspiration (`ET₀`) paired with a visual trend chart tailored to the active coordinates.

### 2. Agronomic & Regional Intelligence for Pakistan
- **Zero-Sensor Field Analysis:** Estimates root-zone soil moisture, daily reference evapotranspiration (`ET₀`), and 48-hour rainfall outlook using live weather and soil data.
- **10 Supported Crops Across Seasons:** Covers key **Rabi** and **Kharif** crops — **Wheat, Rice, Cotton, Sugarcane, Maize, Potato, Tomato, Onion, Chilli, and Citrus** — with crop-specific moisture thresholds and watering recommendations.
- **Regional Soil Fallback System:** Queries live topsoil texture and pH from **ISRIC SoilGrids** and automatically falls back to curated regional Pakistani soil profiles (`backend/config/regional_soil_fallback.json`) if live soil tiles time out or are unavailable.
- **Practical Watering Context:** Designed to support decisions around scheduled canal **Warabandi** turns, tubewell runtime costs, and upcoming rain windows across **Punjab, Sindh, KPK, Balochistan, Gilgit-Baltistan, Islamabad, and Azad Kashmir**.

### 3. Accessibility, Map & Bilingual AI Advisory
- **Interactive Map & GPS:** Leaflet satellite/street map with GPS support and reverse geocoding (via OpenStreetMap Nominatim) to identify towns, sectors, or rural localities from coordinates.
- **Bilingual Support (`EN` / `اردو`):** Instant one-tap switching between English and right-to-left (`RTL`) Urdu Nastaliq layout across headings, cards, and guidance.
- **Optional Gemini AI Summaries & Follow-Up Q&A:** Generates plain-language English and Urdu irrigation summaries and answers context-aware follow-up questions tied to the saved field analysis when `GEMINI_API_KEY` is configured (with built-in rule/template fallbacks when offline or unconfigured).
- **Mobile-First Responsive UI:** Tuned for both narrow mobile screens (`320px–460px`) and desktop viewports with clean spacing and zero login walls.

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
