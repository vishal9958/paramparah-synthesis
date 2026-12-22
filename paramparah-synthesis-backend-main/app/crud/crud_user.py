# app/crud/crud_user.py

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models.token import RefreshToken
from app.models.user import User
from app.schemas.user import UserCreate
from app.core.security import get_password_hash, verify_password


def get_user_by_email(db: Session, email: str):
    return db.query(User).filter(User.email == email).first()

def get_user_by_email_any_case(db: Session, email: str):
    """The user with this email whatever its case (the database's own comparison may be case-sensitive)."""
    return db.query(User).filter(func.lower(User.email) == email.strip().lower()).first()

def update_preferences(db: Session, user: User, patch: dict) -> User:
    """
    Merges `patch` into the user's preferences ({key: value}; a None value clears the key) and saves them.
    A NEW dict is assigned: SQLAlchemy does not see an in-place change of a JSON column's dict.
    """
    merged = {**(user.preferences or {}), **patch}
    user.preferences = {key: value for key, value in merged.items() if value is not None}
    db.commit()
    db.refresh(user)
    return user

def create_user(db: Session, user: UserCreate):
    """Create user with password (non-Azure registration)"""
    hashed_password = get_password_hash(user.password)
    db_user = User(
        email=user.email,
        hashed_password=hashed_password,
        role=user.role,
        modules=getattr(user, 'modules', [])  # Get modules from schema if provided
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    return db_user

def _has_password():
    return and_(User.hashed_password.isnot(None), User.hashed_password != "")

def list_accounts(db: Session, *, search: str | None, sign_in: str, limit: int) -> tuple[int, list[User]]:
    """
    Every user, newest first, for the Users page: (how many match, the first `limit` of them).
    `sign_in` is "all", "microsoft" (no password stored) or "password"; `search` matches the email or name.
    """
    query = db.query(User)
    if sign_in == "password":
        query = query.filter(_has_password())
    elif sign_in == "microsoft":
        query = query.filter(~_has_password())
    if search and search.strip():
        term = search.strip()
        query = query.filter(or_(User.email.icontains(term, autoescape=True), User.name.icontains(term, autoescape=True)))
    total = query.count()
    return total, query.order_by(User.created_at.desc(), User.email).limit(limit).all()

def get_guest(db: Session, user_id: str) -> User | None:
    """A guest: signs in with a password and has the plain "user" role. A Microsoft user or an admin is never one."""
    return db.query(User).filter(User.id == str(user_id), User.role == "user", _has_password()).first()

def create_guest(db: Session, *, email: str, password: str) -> User:
    guest = User(email=email, hashed_password=get_password_hash(password), role="user", is_active=True)
    db.add(guest)
    db.commit()
    db.refresh(guest)
    return guest

def set_password(db: Session, user: User, password: str) -> User:
    user.hashed_password = get_password_hash(password)
    db.commit()
    db.refresh(user)
    return user

def set_active(db: Session, user: User, is_active: bool) -> User:
    user.is_active = is_active
    db.commit()
    db.refresh(user)
    return user

def create_azure_user(db: Session, oid: str, email: str, name: str, roles: list[str]) -> User:
    """
    Create new user from Azure AD info.
    """
    

    user = User(
        oid=oid,
        email=email,
        name=name,
        role=roles[0] if roles else 'user',  # Default to 'user' if no roles provided
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

def authenticate(db: Session, *, email: str, password: str) -> User | None:
    # A guest's email is stored in lower case; what they type may not be.
    user = get_user_by_email(db, email=email) or get_user_by_email_any_case(db, email=email)
    if not user:
        return None
    if not verify_password(password, user.hashed_password):
        return None
    return user

def get_user(db: Session, user_id: str):
    return db.query(User).filter(User.id == str(user_id)).first()

def get_refresh_token_id_by_user_id(db: Session, user_id: str):
    return db.query(RefreshToken).filter(RefreshToken.user_id == str(user_id)).first().id if db.query(RefreshToken).filter(RefreshToken.user_id == str(user_id)).first() else None

def get_user_by_azure_id(db: Session, azure_user_id: str) -> User | None:
    """Get user by Azure AD object ID"""
    return db.query(User).filter(User.oid == azure_user_id).first()

def update_user_azure_id(db: Session, user_id: int, azure_user_id: str) -> User:
    """Update user's Azure AD object ID"""
    user = db.query(User).filter(User.id == user_id).first()
    if user:
        user.oid = azure_user_id
        db.commit()
        db.refresh(user)
    return user


def update_user_role(db: Session, user_id: int, new_roles: list[str]) -> User:
    """
    Update user role and modules from Azure AD roles.

    Called on every Azure login to sync user permissions with Azure AD.
    Parses Azure roles into (role, modules) using RoleMapper.

    Args:
        db: Database session
        user_id: User ID to update
        new_roles: List of role strings from Azure AD token

    Returns:
        Updated User object
    """
    user = db.query(User).filter(User.id == user_id).first()

    if not user:
        return user

    # Parse Azure roles
    parsed_role = new_roles[0] if new_roles else 'user'  # Default to 'user' if no roles provided

    # Update if anything changed
    if user.role != parsed_role:
        user.role = parsed_role
        db.commit()
        db.refresh(user)

    return user    