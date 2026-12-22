import jwt
from jwt import PyJWKClient
from typing import List
from pydantic import BaseModel, Field
from fastapi import HTTPException, status
 
from app.core.config import settings
 
AZURE_TENANT_ID = settings.AZURE_TENANT_ID
AZURE_CLIENT_ID = f"api://{settings.AZURE_CLIENT_ID}"
AZURE_JWKS_URL = f"https://login.microsoftonline.com/{AZURE_TENANT_ID}/discovery/v2.0/keys"
 
 
class AzureTokenData(BaseModel):
    access_token: str
    # Populated after validation — not sent by frontend
    roles: List[str] = Field(default_factory=list)
    email: str = ""
    name: str = ""
    oid: str = ""         # Azure object ID — stable unique user identifier
 
 
class AzureTokenValidator:
    def __init__(self):
        self.jwks_client = PyJWKClient(AZURE_JWKS_URL)
 
    def validate_azure_token(self, token: str) -> AzureTokenData:
        try:
            signing_key = self.jwks_client.get_signing_key_from_jwt(token)
 
            VALID_ISSUERS = [
                f"https://login.microsoftonline.com/{AZURE_TENANT_ID}/v2.0",
                f"https://sts.windows.net/{AZURE_TENANT_ID}/",
            ]
 
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256"],
                audience=AZURE_CLIENT_ID,
                issuer=VALID_ISSUERS,
            )
            
 
            # Extract roles — Azure puts them in payload["roles"] only if
            # the user has been assigned a role in the App Registration.
            # Falls back to [] if no roles are assigned.
            roles: List[str] = payload.get("roles", [])
 
            return AzureTokenData(
                access_token=token,
                roles=roles,
                email=payload.get("unique_name", ""),
                name=payload.get("name", ""),
                oid=payload.get("oid", ""),
            )
 
        except jwt.ExpiredSignatureError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Azure token has expired",
            )
        except jwt.InvalidTokenError as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid Azure token: {str(e)}",
            )