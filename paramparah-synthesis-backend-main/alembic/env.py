import configparser
from logging.config import fileConfig

from sqlalchemy import create_engine

from alembic import context

from app.db.base import Base

# Import all your models here so that Base.metadata is populated
from app.models.user import User
from app.models.token import RefreshToken
from app.models.conversation import Conversation, Message
from app.models.shared_result import SharedResult
from app.models.feedback import Feedback
from app.models.dashboard import Dashboard, DashboardVisual
from app.core.config import settings

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

config.file_config = configparser.ConfigParser(interpolation=None)
config.file_config.read(config.config_file_name)

config.set_main_option("sqlalchemy.url", settings.DATABASE_URL)

# Interpret the config file for Python logging.
# This line sets up loggers basically.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# add your model's MetaData object here
# for 'autogenerate' support
# from myapp import mymodel
# target_metadata = mymodel.Base.metadata
target_metadata = Base.metadata

# other values from the config, defined by the needs of env.py,
# can be acquired:
# my_important_option = config.get_main_option("my_important_option")
# ... etc.


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode.

    This configures the context with just a URL
    and not an Engine, though an Engine is acceptable
    here as well.  By skipping the Engine creation
    we don't even need a DBAPI to be available.

    Calls to context.execute() here emit the given string to the
    script output.

    """
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""

    cert_path = settings.DATABASE_SSL_CERT_PATH

    # Create engine with SSL configuration
    ssl_args = {}
    if cert_path:
        ssl_args = { 'ssl_ca': cert_path }


    connectable = create_engine(config.get_main_option("sqlalchemy.url"), connect_args=ssl_args)
    with connectable.connect() as connection:
        context.configure(
            connection=connection, target_metadata=target_metadata,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()


