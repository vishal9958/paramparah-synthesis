# app/core/logging_config.py
import sys
import logging

def setup_logging():
    # Get the root logger
    logger = logging.getLogger()
    logger.setLevel(logging.INFO)

    # Create a handler to write to stdout
    handler = logging.StreamHandler(sys.stdout)
    
    # Create a formatter and add it to the handler
    # This format includes timestamp, logger name, level, and message
    formatter = logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s')
    handler.setFormatter(formatter)
    
    # Add the handler to the logger
    # This check prevents adding duplicate handlers on FastAPI's auto-reload
    if not logger.handlers:
        logger.addHandler(handler)

# You would replace print() statements in your code with this:
# import logging
# log = logging.getLogger(__name__)
# log.info("This is an info message.")
# log.error("This is an error.", exc_info=True) # exc_info=True logs the stack trace