# User access: guests who sign in with a password, and blocking users

**Date:** 2026-10-21
**Type:** Additive. New endpoints, one new field on `GET /users/me`, and two small behaviour changes (see "Changed behaviour"). **No migration, no new setting.** Microsoft sign-in is unchanged.
**Backend files:** new `app/services/user_access_service.py`; edited `app/api/endpoints/admin.py`, `app/api/endpoints/user.py`, `app/api/deps.py`, `app/crud/crud_user.py`, `app/crud/crud_token.py`, `app/crud/__init__.py`, `app/models/user.py`, `app/schemas/admin.py`, `app/schemas/user.py`, `app/schemas/__init__.py`.

---

## Why
There was no way to let a person outside the Microsoft tenant in: the only API for adding a password user needs a shared key and does not work. A superadmin can now allow a person by email from the app, and can see and block every user.

A **guest** is a user with a password and the plain `user` role. Microsoft accounts never have a password here, so they never show up as guests, and a guest can never be an admin. Password sign-in only works for users that have a password, so only people added this way (or earlier through the key endpoint) can use it.

## New endpoints (all `SUPERADMIN` only)
- `GET /api/v1/admin/accounts?search=&sign_in=all|microsoft|password&limit=` → `{total, accounts:[{id, email, name, role, sign_in, is_guest, is_active, is_self, created_at}]}`, newest first, first `limit` (default and maximum 200). Never a password or hash.
- `POST /api/v1/admin/guests` `{email, password?}` → **201** `{account, password}`. The email is trimmed and lower-cased; an existing user with that email (any case) → **409**. `password` is optional: 8 to 72 characters (and at most 72 bytes, the limit of bcrypt), or empty to have one generated (14 characters, no look-alikes such as `l`, `1`, `O`, `0`).
- `POST /api/v1/admin/guests/{id}/password` `{password?}` → `{account, password}`. The old password stops working and the guest's refresh token is deleted. Not a guest (a Microsoft user, an admin) → **404**.
- `PATCH /api/v1/admin/accounts/{id}` `{is_active}` → the account. Blocks or unblocks any user except yourself (**400**). Blocking deletes the user's refresh token.

The password is in the response of create and reset **only**, once. It is not logged and not returned by the list.

## For every signed-in user
- `POST /api/v1/users/me/password` `{current_password, new_password}` → **204**. For accounts with a password. Wrong current password, same password, or a Microsoft account → **400** with the sentence to show (never 401/403: the client treats those as an expired session). New password 8 to 72.
- `GET /api/v1/users/me` has `has_password: bool` (the Settings page shows the Password row only when true).

## Changed behaviour
- **`POST /users/refresh`** returns **401** for an inactive or missing user (it used to renew the session for anyone with a valid token), so a blocked user is out when the access token they hold ends.
- **`deps.get_current_user`** returns **401** (was 400) for an inactive user. The client answers a 401 by trying to renew the session, which fails, and signs the user out; with 400 a blocked user was left on a page whose every request failed. Message unchanged: `Inactive user`.
- Password sign-in finds the account whatever the case of the email typed (guests are stored in lower case).

## Not changed
Microsoft sign-in (`/users/azure-login`), including creating the account on first sign-in and re-reading the role from Azure AD. A blocked Microsoft user is refused by the existing `Inactive user` check. `POST /users` (shared key) is untouched.

## Deploy
Backend first, then the frontend; nothing to migrate. `API_Endpoint_Documentation.docx` needs the endpoints above added by hand.
