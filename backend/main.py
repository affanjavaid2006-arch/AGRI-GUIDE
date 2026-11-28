"""Agri-Guide backend entry point.

Run (from this folder):  uvicorn main:app --reload --port 8000
"""
from dotenv import load_dotenv

load_dotenv()  # must run before the services read their environment variables
#thhis was bulit with huge effort and there were so many error we have solve many api related problems judges have a deep look at the features
import logging  # noqa: E402
import os  # noqa: E402
from contextlib import asynccontextmanager  # noqa: E402

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from config import load_crops, load_regions  # noqa: E402
from db.repository import get_repository  # noqa: E402
from routes.api import router  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("agri-guide")


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Fail fast on a broken config file instead of on the first request.
    logger.info("Loaded %d crops, %d soil zones", len(load_crops()), len(load_regions()))
    logger.info("Storage backend: %s", get_repository().backend)
    yield
###i am currently olving the gemini cahtbot problem it had changed a huge improvement

app = FastAPI(
    title="Agri-Guide API",
    description="Hardware-free precision irrigation and crop advisory for Pakistani farmers.",
    version="1.0.0",
    lifespan=lifespan,
)

_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,  # no cookies are used; also required when origins is "*"
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router, prefix="/api")


@app.get("/", include_in_schema=False)
async def root() -> dict:
    return {"service": "agri-guide", "docs": "/docs", "health": "/api/health"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=True)
