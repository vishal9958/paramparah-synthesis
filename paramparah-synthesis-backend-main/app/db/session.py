from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import QueuePool

from app.core.config import settings

cert_path = settings.DATABASE_SSL_CERT_PATH

ssl_args = {}
if cert_path:
    ssl_args = {'ssl_ca': cert_path}

# MySQL Engine with optimized connection pooling
engine = create_engine(
    settings.DATABASE_URL,
    poolclass=QueuePool,           
    pool_size=50,                   
    max_overflow=10,               
    pool_pre_ping=True,            
    pool_recycle=3600,             
    pool_timeout=30,               
    echo=False,                    
    connect_args={
        **ssl_args,                
        'connect_timeout': 60,     
    }
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
