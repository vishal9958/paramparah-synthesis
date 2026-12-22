import re
import logging
from typing import List, Optional
from langchain_community.utilities import SQLDatabase

log = logging.getLogger(__name__)

class ValidationResult:
    def __init__(self, is_valid: bool = True, error_message: str = "", warnings: Optional[List[str]] = None):
        self.is_valid = is_valid
        self.error_message = error_message
        self.warnings = warnings if warnings is not None else []


class SqlValidator:
    # Forbidden keywords for write/unsafe operations
    FORBIDDEN_KEYWORDS = {
        "INSERT", "UPDATE", "DELETE", "TRUNCATE", "DROP", "CREATE", "ALTER",
        "EXEC", "EXECUTE", "sp_executesql", "MERGE", "BULK", "OPENROWSET",
        "OPENDATASOURCE", "xp_cmdshell", "sp_configure", "RESTORE", "BACKUP",
        "DBCC", "SHUTDOWN", "KILL", "RECONFIGURE"
    }

    @staticmethod
    def validate_read_only_sql(sql_query: str) -> ValidationResult:
        """
        Fast validation focused on security and basic structure.
        Skips expensive database syntax validation since errors will be 
        caught during actual execution anyway.
        """
        result = ValidationResult(is_valid=True)

        if not sql_query or not sql_query.strip():
            return ValidationResult(False, "SQL query cannot be null or empty")

        cleaned_query = SqlValidator._clean_sql_query(sql_query)

        # Security checks - prevent malicious operations
        forbidden_check = SqlValidator._check_forbidden_operations(cleaned_query)
        if not forbidden_check.is_valid:
            return forbidden_check

        # Ensure starts with SELECT or WITH (read-only)
        if not SqlValidator._starts_with_allowed_operation(cleaned_query):
            return ValidationResult(False, "Query must start with SELECT or WITH (CTE)")

        # Check for dangerous patterns
        SqlValidator._check_for_dangerous_patterns(cleaned_query, result)

        # Basic syntax validation (fast, catches obvious errors)
        basic_syntax = SqlValidator.validate_basic_sql_syntax(sql_query)
        if not basic_syntax.is_valid:
            return basic_syntax
        result.warnings.extend(basic_syntax.warnings)

        return result

    @staticmethod
    def _clean_sql_query(query: str) -> str:
        # Remove comments
        query = re.sub(r"--.*$", "", query, flags=re.MULTILINE)
        query = re.sub(r"/\*.*?\*/", "", query, flags=re.DOTALL)
        # Collapse whitespace
        query = re.sub(r"\s+", " ", query).strip()
        return query

    @staticmethod
    def _check_forbidden_operations(query: str) -> ValidationResult:
        # Tokenize query
        words = re.split(r"\W+", query)
        words = [w for w in words if w]

        for word in words:
            if word.upper() in SqlValidator.FORBIDDEN_KEYWORDS:
                return ValidationResult(False, f"Forbidden operation detected: {word.upper()}")

        # Injection/dangerous patterns
        dangerous_patterns = [
            r";\s*(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE)",
            r"UNION\s+.*\s+(INSERT|UPDATE|DELETE)",
            r"1\s*=\s*1.*[;]\s*(INSERT|UPDATE|DELETE)",
            r"'\s*;\s*(INSERT|UPDATE|DELETE|DROP)"
        ]
        for pattern in dangerous_patterns:
            if re.search(pattern, query, flags=re.IGNORECASE):
                return ValidationResult(False, "Potentially malicious SQL pattern detected")

        return ValidationResult(True)

    @staticmethod
    def _starts_with_allowed_operation(query: str) -> bool:
        return re.match(r"^(SELECT|WITH)\s", query.strip(), flags=re.IGNORECASE) is not None

    @staticmethod
    def _check_for_dangerous_patterns(query: str, result: ValidationResult):
        if re.search(r"EXEC\s*\(", query, flags=re.IGNORECASE):
            result.warnings.append("Dynamic SQL execution detected")
        if re.search(r"xp_\w+", query, flags=re.IGNORECASE):
            result.warnings.append("Extended procedure call detected")
        if re.search(r"OPEN(QUERY|ROWSET)", query, flags=re.IGNORECASE):
            result.warnings.append("External data source access detected")

    @staticmethod
    def validate_basic_sql_syntax(sql_query: str) -> ValidationResult:
        """Basic syntax checks that catch obvious errors without database round-trip."""
        result = ValidationResult(True)

        try:
            # Parentheses balance
            if sql_query.count("(") != sql_query.count(")"):
                return ValidationResult(False, "Unmatched parentheses in SQL query")

            # Quotes balance
            if sql_query.count("'") % 2 != 0:
                return ValidationResult(False, "Unmatched single quotes in SQL query")

            # Double quotes balance
            if sql_query.count('"') % 2 != 0:
                return ValidationResult(False, "Unmatched double quotes in SQL query")

            # Basic SELECT...FROM structure check
            if not re.search(r"SELECT\s+.+\s+FROM\s+\w+", sql_query, flags=re.IGNORECASE | re.DOTALL):
                if not sql_query.strip().upper().startswith("WITH"):
                    result.warnings.append("Query may be missing proper SELECT...FROM structure")

            return result
        except Exception as ex:
            return ValidationResult(False, f"Syntax validation error: {ex}")