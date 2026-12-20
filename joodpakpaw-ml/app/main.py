from __future__ import annotations

import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Path, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
import math

logger = logging.getLogger(__name__)

from app.config import Settings, load_settings
from app.database import DatabaseClient
from app.engine.hybrid import HybridRecommender
from app.schemas import (
    HealthResponse,
    RankCandidatesRequest,
    RecommendationResponse,
    RefreshResponse,
)


def create_app(
    settings: Settings | None = None,
    data_source: DatabaseClient | None = None,
    recommender: HybridRecommender | None = None,
) -> FastAPI:
    active_settings = settings or load_settings()
    active_db = data_source or DatabaseClient(active_settings.database_url)
    active_recommender = recommender or HybridRecommender(
        data_source=active_db,
        snapshot_ttl_seconds=active_settings.snapshot_ttl_seconds,
        time_decay_lambda=active_settings.time_decay_lambda,
    )

    is_prod = active_settings.app_env == "production"

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        if data_source is None and active_settings.database_url:
            try:
                opened = await asyncio.to_thread(active_db.open_if_configured)
                if opened:
                    await asyncio.to_thread(active_recommender.get_snapshot)
            except Exception as exc:
                logger.warning("ML startup warm-up failed (will retry lazily): %s", exc)
        yield
        if data_source is None:
            active_db.close()

    def verify_ml_secret(
        request: Request,
        x_ml_secret: Optional[str] = Header(default=None, alias="X-ML-Secret"),
    ) -> None:
        cfg: Settings = request.app.state.settings
        if cfg.ml_internal_secret:
            if not x_ml_secret or not hmac.compare_digest(x_ml_secret, cfg.ml_internal_secret):
                raise HTTPException(status_code=403, detail="Invalid or missing X-ML-Secret")
        elif cfg.app_env == "production":
            raise HTTPException(
                status_code=503,
                detail="ML_INTERNAL_SECRET must be configured in production",
            )

    application = FastAPI(
        title="JoodPakPaw V2 Hybrid ML Service",
        version="2.0.0",
        lifespan=lifespan,
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )

    application.state.settings = active_settings
    application.state.db = active_db
    application.state.recommender = active_recommender

    def _sanitize_validation_value(val):
        if isinstance(val, float) and not math.isfinite(val):
            return str(val)
        if isinstance(val, list):
            return [_sanitize_validation_value(x) for x in val]
        if isinstance(val, dict):
            return {k: _sanitize_validation_value(v) for k, v in val.items()}
        return val

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError):
        return JSONResponse(
            status_code=422,
            content={"detail": _sanitize_validation_value(exc.errors())},
        )

    @application.get("/health", response_model=HealthResponse)
    def health(request: Request) -> HealthResponse:
        db: DatabaseClient = request.app.state.db
        rec: HybridRecommender = request.app.state.recommender
        db_connected = db.ping()
        if db_connected and rec.catalog_size() == 0:
            try:
                rec.get_snapshot()
            except Exception as exc:
                logger.warning("Health lazy catalog warm-up failed: %s", exc)
        return HealthResponse(
            status="ok" if db_connected else "degraded",
            service="joodpakpaw-ml",
            catalog_size=rec.catalog_size(),
            snapshot_age_seconds=rec.snapshot_age_seconds(),
            db_connected=db_connected,
        )

    @application.get(
        "/ml/v1/recommend/user/{user_id}",
        response_model=RecommendationResponse,
        response_model_exclude_none=True,
        dependencies=[Depends(verify_ml_secret)],
    )
    def recommend_for_user(
        request: Request,
        user_id: int = Path(ge=1, le=2_147_483_647),
        limit: int = Query(default=10, ge=1, le=50),
        debug: bool = Query(default=False),
        lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
        lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    ) -> RecommendationResponse:
        rec: HybridRecommender = request.app.state.recommender
        result = rec.recommend_for_user(
            user_id=user_id,
            limit=limit,
            debug=debug,
            user_lat=lat,
            user_lng=lng,
        )
        return RecommendationResponse(
            strategy=result.strategy,
            snapshot_age_seconds=result.snapshot_age_seconds,
            total_candidates=result.total_candidates,
            recommendations=result.recommendations,
        )

    @application.get(
        "/ml/v1/recommend/cold-start",
        response_model=RecommendationResponse,
        response_model_exclude_none=True,
        dependencies=[Depends(verify_ml_secret)],
    )
    def recommend_cold_start(
        request: Request,
        limit: int = Query(default=10, ge=1, le=50),
        debug: bool = Query(default=False),
        lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
        lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    ) -> RecommendationResponse:
        rec: HybridRecommender = request.app.state.recommender
        result = rec.recommend_cold_start(
            limit=limit,
            debug=debug,
            user_lat=lat,
            user_lng=lng,
        )
        return RecommendationResponse(
            strategy=result.strategy,
            snapshot_age_seconds=result.snapshot_age_seconds,
            total_candidates=result.total_candidates,
            recommendations=result.recommendations,
        )

    @application.get(
        "/ml/v1/recommend/similar/{property_id}",
        response_model=RecommendationResponse,
        response_model_exclude_none=True,
        dependencies=[Depends(verify_ml_secret)],
    )
    def recommend_similar(
        request: Request,
        property_id: int = Path(ge=1, le=2_147_483_647),
        limit: int = Query(default=8, ge=1, le=50),
        viewer_id: Optional[str] = Query(default=None),
        debug: bool = Query(default=False),
    ) -> RecommendationResponse:
        parsed_viewer_id: int | None = None
        if viewer_id is not None and viewer_id.strip() != "":
            try:
                parsed_viewer_id = int(viewer_id.strip())
            except ValueError as exc:
                raise HTTPException(status_code=422, detail="viewer_id must be an integer") from exc
            if parsed_viewer_id < 1 or parsed_viewer_id > 2_147_483_647:
                raise HTTPException(status_code=422, detail="viewer_id out of range")

        rec: HybridRecommender = request.app.state.recommender
        result = rec.recommend_similar(
            property_id=property_id,
            limit=limit,
            viewer_id=parsed_viewer_id,
            debug=debug,
        )
        if result is None:
            raise HTTPException(
                status_code=404,
                detail=f"Property {property_id} not found in active catalog",
            )
        return RecommendationResponse(
            strategy=result.strategy,
            snapshot_age_seconds=result.snapshot_age_seconds,
            total_candidates=result.total_candidates,
            recommendations=result.recommendations,
        )

    @application.post(
        "/ml/v1/rank/candidates",
        response_model=RecommendationResponse,
        response_model_exclude_none=True,
        dependencies=[Depends(verify_ml_secret)],
    )
    def rank_candidates(
        request: Request,
        payload: RankCandidatesRequest,
    ) -> RecommendationResponse:
        rec: HybridRecommender = request.app.state.recommender
        result = rec.rank_candidates(
            user_id=payload.user_id,
            candidate_property_ids=payload.candidate_property_ids,
            filter_context=payload.filter_context,
            user_lat=payload.lat,
            user_lng=payload.lng,
            debug=payload.debug,
        )
        return RecommendationResponse(
            strategy=result.strategy,
            snapshot_age_seconds=result.snapshot_age_seconds,
            total_candidates=result.total_candidates,
            recommendations=result.recommendations,
        )

    @application.post(
        "/ml/v1/refresh",
        response_model=RefreshResponse,
        dependencies=[Depends(verify_ml_secret)],
    )
    def refresh_catalog(request: Request) -> RefreshResponse:
        rec: HybridRecommender = request.app.state.recommender
        catalog_size, snapshot_age = rec.refresh_snapshot()
        return RefreshResponse(
            refreshed=True,
            catalog_size=catalog_size,
            snapshot_age_seconds=snapshot_age,
        )

    return application


app = create_app()
