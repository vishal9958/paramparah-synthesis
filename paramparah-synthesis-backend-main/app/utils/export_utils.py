import csv
import io
from typing import List, Dict, Any

def generate_csv_stream(data: List[Dict[str, Any]], table_schema: List[Dict[str, Any]]):
    """
    Generator function that yields CSV lines.
    Uses table_schema to map Technical Keys -> Friendly Headers.
    """
    # 1. Prepare Headers mapping
    # Schema example: [{'header': 'Release Date', 'accessor': 'name'}, ...]
    field_names = [col['accessor'] for col in table_schema]
    display_headers = [col['header'] for col in table_schema]
    
    # Create an in-memory string buffer
    buffer = io.StringIO()
    writer = csv.writer(buffer)

    # 2. Write Header Row
    writer.writerow(display_headers)
    
    # Yield the header
    buffer.seek(0)
    yield buffer.read()
    buffer.seek(0)
    buffer.truncate(0)

    # 3. Write Data Rows
    for row in data:
        # Extract values in the order of headers
        # We use .get(key, "") to handle missing values safely
        row_values = [row.get(key, "") for key in field_names]
        
        writer.writerow(row_values)
        
        # Yield the current chunk (row)
        buffer.seek(0)
        yield buffer.read()
        buffer.seek(0)
        buffer.truncate(0)