import enum
import uuid
from sqlalchemy import Column, String, Boolean, Enum, DateTime, func, CHAR, JSON
from sqlalchemy.orm import relationship

from app.db.base import Base

class UserRole(str, enum.Enum):
    """
    User authority roles (not to be confused with module access).
    - SUPERADMIN: System administrator (full access)
    - ADMIN: Organization administrator (full access)
    - USER: Regular user (module-based access)
    """
    SUPERADMIN = "superadmin"
    ADMIN = "admin"
    USER = "user"

class User(Base):
    __tablename__ = "users"

    id = Column(CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name = Column(String(255), nullable=True)

    oid = Column(String(255), unique=True, index=True, nullable=True)

    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=True)
    role = Column(
        Enum("superadmin", "admin", "user", name="userrole"),
        nullable=False,
        default="user"
    )
    is_active = Column(Boolean(), default=True)
    # The user's UI preferences as a JSON object (see app.schemas.user.UserPreferences); NULL = none chosen.
    preferences = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    feedback = relationship("Feedback", back_populates="user", cascade="all, delete-orphan")

    @property
    def has_password(self) -> bool:
        """Signs in with an email and password (a guest), as opposed to Microsoft, which never leaves a password here."""
        return bool(self.hashed_password)

    # Note: Access control logic is handled by AccessControl service (app/services/access_control.py)
    # Use AccessControl.get_user_modules(user) and AccessControl.has_module_access(user, module)