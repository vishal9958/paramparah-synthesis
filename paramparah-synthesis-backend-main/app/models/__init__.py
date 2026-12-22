# app/models/__init__.py

# Import all your models here. The order doesn't matter in this file.
# This ensures that when 'app.models' is imported, all these classes are defined.
from .user import User
from .token import RefreshToken
from .conversation import Conversation, Message
from .feedback import Feedback
from .shared_result import SharedResult
from .dashboard import Dashboard, DashboardVisual