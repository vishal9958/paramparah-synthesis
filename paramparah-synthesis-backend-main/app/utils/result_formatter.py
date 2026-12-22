from decimal import Decimal
import datetime

def clean_for_json(obj):
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, (datetime.date, datetime.datetime, datetime.time)):
        return obj.isoformat()
    return obj

def normalize_result(rows):
    return [
        {k: clean_for_json(v) for k, v in row.items()}
        for row in rows
    ]