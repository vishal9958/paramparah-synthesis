# app/db/source_db.py
import pyodbc
import logging
from typing import Optional
from sqlalchemy import create_engine
from sqlalchemy.pool import QueuePool
from langchain_community.utilities import SQLDatabase

from app.core.config import settings

log = logging.getLogger(__name__)

db_connection: Optional[SQLDatabase] = None
source_engine = None


def _require_source_connection_string() -> str:
    connection_string = settings.SOURCE_CONNECTION_STRING
    if not connection_string or not connection_string.strip():
        raise RuntimeError(
            "Source database is not configured. Set SOURCE_CONNECTION_STRING "
            "before querying source data."
        )
    return connection_string


def get_db_connection():
    """
    Initializes and returns a LangChain SQLDatabase object by manually creating
    a SQLAlchemy engine configured to use a raw ODBC connection string with connection pooling.
    """
    global source_engine
    connection_string = _require_source_connection_string()
    
    if source_engine is None:
        # Creator function that uses pyodbc.connect directly
        def creator():
            conn = pyodbc.connect(connection_string, autocommit=True)
            return conn
        
        # Create the SQLAlchemy engine with connection pooling
        source_engine = create_engine(
            "mssql+pyodbc://",
            creator=creator,
            poolclass=QueuePool,           
            pool_size=5,                  
            max_overflow=10,              
            pool_pre_ping=True,            
            pool_recycle=3600,             
            pool_timeout=30,               
            echo=False,                   
        )
        
        log.info("--- Source DB Engine Created with Connection Pooling ---")
    
    # Now we instantiate SQLDatabase with our custom engine
    db = SQLDatabase(
        engine=source_engine,
        schema=settings.SOURCE_SCHEMA,
        sample_rows_in_table_info=2,
        view_support=True
    )
    return db

def get_source_db():
    """
    Provides access to the shared database connection object.
    If the connection doesn't exist, it creates it (Lazy Initialization).
    """
    global db_connection
    _require_source_connection_string()
    if db_connection is None:
        log.info("--- Initializing Source DB Connection ---")
        db_connection = get_db_connection()
    return db_connection


def get_source_engine():
    """
    Provides access to the raw SQLAlchemy engine behind the source DB
    connection (initializing it via get_db_connection() if needed). Callers
    that need genuine bound-parameter execution (sqlalchemy.text with a
    :param placeholder) should use this instead of get_source_db()'s
    LangChain SQLDatabase wrapper, which doesn't cleanly support that.
    """
    global source_engine
    _require_source_connection_string()
    if source_engine is None:
        get_db_connection()
    return source_engine