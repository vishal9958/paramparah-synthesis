import re

def process_enriched_message(payload_message):
    """
        This function takes a message with enriched entities in the format [[entity_name|entity_type]] and processes it in two ways:
        1. Clean version for chat history: It removes the brackets and the type, leaving just the entity name.
        2. Instructional version for LLM prompts: It retains the entity name and adds explicit hints
    """
    
    # 1. For Chat History (Clean version)
    # This removes the brackets and the type
    clean_message = re.sub(r'\[\[(.*?)\|.*?\]\]', r'\1', payload_message)
    
    # 2. For the LLM Prompt (Instructional version)
    # This gives the LLM explicit hints
    # Result: "What is the revenue for Gladiator II (Entity: movie) at PVR Saket (Entity: cinema)?"
    llm_message = re.sub(r'\[\[(.*?)\|(.*?)\]\]', r'\1 (Entity: \2)', payload_message)
    

    return clean_message, llm_message