# app/main.py

import logging
from contextlib import asynccontextmanager
from fastapi.responses import JSONResponse
from fastapi import FastAPI, Request, status, Depends
from app.core.logging_config import setup_logging
from fastapi.middleware.cors import CORSMiddleware

setup_logging()
log = logging.getLogger(__name__)

from app.api.deps import health_check_mysql_db, health_check_source_db
from app.api.endpoints import admin, user
from app.api.endpoints import chat
from app.api.endpoints import context
from app.api.endpoints import feedback
from app.api.endpoints import conversation
from app.api.endpoints import conversation_action
from app.api.endpoints import dashboard
from app.api.endpoints import ppt
from app.api.endpoints import period
from app.api.endpoints.public_endpoints import public_router as share_public_router
from app.services import chat_runner


log.info("Starting CogitX Enterprise Data Intelligence CMO Instance")


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    # Shutdown: chat generations run as detached tasks (they outlive their
    # HTTP connection). Stop accepting new turns, give in-flight ones a grace
    # period to finish, then cancel the rest - each marks its own message
    # row failed/generation_interrupted rather than leaving it 'generating'.
    await chat_runner.shutdown()


app = FastAPI(title="CogitX Enterprise Data Intelligence CMO Instance", lifespan=lifespan)

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    log.error(f"Unhandled exception for request {request.method} {request.url}", exc_info=exc)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An internal server error occurred."},
    )

origins = [
    "http://localhost",
    "http://localhost:3000",
    "http://localhost:5173",
    "http://localhost:5174",
    "https://lemon-sand-056c86510.5.azurestaticapps.net",
    "https://paramparah-synthesis-frontend-main.vercel.app",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True, # Important for cookies (like our refresh_token)
    allow_methods=["*"],    # Allow all methods (GET, POST, etc.)
    allow_headers=["*"],    # Allow all headers
    # Without this a cross-origin browser can't read these response headers.
    expose_headers=["X-Conversation-ID", "X-Message-ID", "X-Human-Message-ID", "Retry-After"],
)


@app.get("/", tags=["Root"])
def read_root():
    return {"message": "Welcome to the CogitX Enterprise Data Intelligence CMO Instance"}

@app.get("/health", tags=["Health"])
def health_check(
    source_db: str = Depends(health_check_source_db),
    mysql_db: str = Depends(health_check_mysql_db),
):
    return {
        "status": "ok",
        "database":{
            **source_db,
            **mysql_db
        }
    }

# Include the user router
app.include_router(user.router, prefix="/api/v1/users", tags=["Users"])

app.include_router(chat.router, prefix="/api/v1/chat", tags=["Chat"])

app.include_router(conversation.router, prefix="/api/v1/conversations", tags=["Conversations"])

app.include_router(conversation_action.router, prefix="/api/v1/conversations", tags=["Conversation Actions"])


app.include_router(context.router, prefix="/api/v1/context", tags=["Context Data"])

app.include_router(share_public_router, prefix='/api/v1', tags=["Public Sharing"])

app.include_router(feedback.router, prefix='/api/v1/feedback', tags=["Feedback"])

app.include_router(admin.router, prefix="/api/v1/admin", tags=["Admin Dashboard"])

app.include_router(dashboard.router, prefix="/api/v1/dashboards", tags=["Dashboard"])

app.include_router(period.router, prefix="/api/v1/periods", tags=["Time Periods"])

app.include_router(ppt.router, prefix="/api/v1/ppt", tags=["PPT Generation"])
