# app/services/user_access_service.py
"""
Who can sign in, as the superadmin's Users page manages it:

  list_accounts        every user: Microsoft ones and the guests who sign in with an email and password
  create_guest         allows a person by email: a user with a password the superadmin shares
  reset_guest_password a new password for a guest (the old one and their session stop working)
  set_active           blocks or unblocks any user but yourself (a blocked user's session ends)
  change_own_password  a signed-in user with a password changing it

A guest is a password account with the plain "user" role. Microsoft accounts have no password here, and their role is
re-read from Azure AD on every sign-in, so this module never edits a role. A password is handed back in the clear only
by create_guest / reset_guest_password, once; nothing here logs it.
"""
import secrets
import string

from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.crud import crud_token, crud_user
from app.models.user import User
from app.schemas.admin import AdminAccount

# bcrypt only reads the first 72 bytes of a password, so a longer one would be silently cut.
MAX_PASSWORD_BYTES = 72
GENERATED_PASSWORD_LENGTH = 14
# No I, O, l, 0 or 1: a password read out over a call or typed from a chat message must not be ambiguous.
_LOWER = "abcdefghijkmnopqrstuvwxyz"
_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_DIGITS = "23456789"


class UserAccessError(Exception):
    """A request that cannot be honoured, with the HTTP status and the sentence the screen shows."""

    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def generate_password() -> str:
    """A random password with a lower-case letter, an upper-case letter and a digit in it."""
    pool = _LOWER + _UPPER + _DIGITS
    while True:
        password = "".join(secrets.choice(pool) for _ in range(GENERATED_PASSWORD_LENGTH))
        if any(c in _LOWER for c in password) and any(c in _UPPER for c in password) and any(c in _DIGITS for c in password):
            return password


def _checked_password(password: str | None) -> str:
    """The password to store: the one given (checked), or a generated one."""
    if password is None:
        return generate_password()
    if len(password.encode("utf-8")) > MAX_PASSWORD_BYTES:
        raise UserAccessError(422, f"The password is too long ({MAX_PASSWORD_BYTES} bytes at most).")
    return password


def to_account(user: User, *, viewer_id: str) -> AdminAccount:
    signs_in_with_password = user.has_password
    return AdminAccount(
        id=str(user.id),
        email=user.email,
        name=user.name,
        role=str(getattr(user.role, "value", user.role)),
        sign_in="password" if signs_in_with_password else "microsoft",
        is_guest=signs_in_with_password and str(getattr(user.role, "value", user.role)) == "user",
        is_active=bool(user.is_active),
        is_self=str(user.id) == str(viewer_id),
        created_at=user.created_at,
    )


def list_accounts(db: Session, *, viewer_id: str, search: str | None, sign_in: str, limit: int) -> tuple[int, list[AdminAccount]]:
    total, users = crud_user.list_accounts(db, search=search, sign_in=sign_in, limit=limit)
    return total, [to_account(user, viewer_id=viewer_id) for user in users]


def create_guest(db: Session, *, viewer_id: str, email: str, password: str | None) -> tuple[AdminAccount, str]:
    """Allows `email` to sign in with a password. Returns the account and the password to share."""
    email = email.strip().lower()
    if crud_user.get_user_by_email_any_case(db, email=email):
        raise UserAccessError(409, "A user with this email already exists.")
    plain = _checked_password(password)
    guest = crud_user.create_guest(db, email=email, password=plain)
    return to_account(guest, viewer_id=viewer_id), plain


def reset_guest_password(db: Session, *, viewer_id: str, guest_id: str, password: str | None) -> tuple[AdminAccount, str]:
    """A new password for a guest. Their old password stops working and their session ends."""
    guest = crud_user.get_guest(db, guest_id)
    if not guest:
        raise UserAccessError(404, "Guest not found.")
    plain = _checked_password(password)
    crud_user.set_password(db, guest, plain)
    crud_token.delete_user_tokens(db, guest.id)
    return to_account(guest, viewer_id=viewer_id), plain


def set_active(db: Session, *, actor_id: str, user_id: str, is_active: bool) -> AdminAccount:
    """Blocks or unblocks a user (not yourself). Blocking ends their session; they cannot renew it."""
    user = crud_user.get_user(db, user_id)
    if not user:
        raise UserAccessError(404, "User not found.")
    if str(user.id) == str(actor_id):
        raise UserAccessError(400, "You can't change your own access.")
    crud_user.set_active(db, user, is_active)
    if not is_active:
        crud_token.delete_user_tokens(db, user.id)
    return to_account(user, viewer_id=actor_id)


def change_own_password(db: Session, user: User, *, current_password: str, new_password: str) -> None:
    if not user.has_password:
        raise UserAccessError(400, "Your account signs in with Microsoft, so there is no password to change here.")
    if not verify_password(current_password, user.hashed_password):
        raise UserAccessError(400, "Your current password is incorrect.")
    if current_password == new_password:
        raise UserAccessError(400, "Choose a password that is different from the current one.")
    crud_user.set_password(db, user, _checked_password(new_password))
