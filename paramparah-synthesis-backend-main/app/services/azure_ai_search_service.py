import json
import logging
from langchain_openai import AzureOpenAIEmbeddings
from azure.search.documents import SearchClient
from azure.core.credentials import AzureKeyCredential
from app.core.config import settings

log = logging.getLogger(__name__)

EMBEDDING_DIMENSIONS = 1536
embeddings = None
if (
    settings.AZURE_OPENAI_API_BASE
    and settings.AZURE_OPENAI_API_KEY
    and settings.AZURE_OPENAI_EMBEDDING_MODEL_NAME
):
    try:
        embeddings = AzureOpenAIEmbeddings(
            azure_endpoint=settings.AZURE_OPENAI_API_BASE,
            api_key=settings.AZURE_OPENAI_API_KEY,
            azure_deployment=settings.AZURE_OPENAI_EMBEDDING_MODEL_NAME,
            api_version="2024-02-01"
        )
    except Exception as e:
        log.error(f"Failed to initialize Azure OpenAI Embeddings: {e}")
else:
    log.info("Azure OpenAI embeddings are not configured; feedback search is disabled.")

search_client = None
if (
    settings.AZURE_AI_SEARCH_ENDPOINT
    and settings.AZURE_AI_SEARCH_API_KEY
    and settings.AZURE_AI_SEARCH_INDEX_NAME
):
    try:
        search_client = SearchClient(
            endpoint=settings.AZURE_AI_SEARCH_ENDPOINT,
            index_name=settings.AZURE_AI_SEARCH_INDEX_NAME,
            credential=AzureKeyCredential(settings.AZURE_AI_SEARCH_API_KEY)
        )
    except Exception as e:
        log.error(f"Failed to initialize Azure Search client: {e}")
else:
    log.info("Azure AI Search is not configured; feedback search is disabled.")


def add_feedback_document(
    message_id: str, 
    question: str, 
    sql_query: str,
    similarity_threshold: float = 0.95,
    check_duplicates: bool = True
):
    """
    Adds a document using Azure OpenAI embeddings and direct Azure Search API.
    
    Args:
        message_id: Unique identifier for the document
        question: The user's question
        sql_query: The SQL query associated with the question
        similarity_threshold: Cosine similarity threshold (0-1, where 1.0 = identical)
        check_duplicates: Whether to check for existing similar questions
    
    Returns:
        bool: True if document was added, False if duplicate was found or error occurred
    """
    if not embeddings or not search_client:
        log.error("Embeddings or search client not initialized.")
        return False

    try:
        if check_duplicates:
            # Generate embedding for duplicate check
            query_embedding = embeddings.embed_query(question)
            
            # Search for similar documents
            results = search_client.search(
                search_text=None,
                vector_queries=[{
                    "kind": "vector",
                    "vector": query_embedding,
                    "fields": "content_vector",
                    "k": 1
                }]
            )
            
            # Check top result
            for result in results:
                score = result['@search.score']
                existing_question = result.get('content', '')
                existing_id = result.get('id', 'unknown')
                
                print(f"Similarity check: score={score:.4f} for '{existing_question[:80]}'")
                
                if score >= similarity_threshold:
                    print(
                        f"Duplicate question detected. New: '{question}' | "
                        f"Existing: '{existing_question}' | "
                        f"Cosine Similarity: {score:.4f} | Existing ID: {existing_id}"
                    )
                    return False
                break  # Only check top result
        
        # No duplicate found - add the document
        question_embedding = embeddings.embed_query(question)
        
        # Prepare document
        document = {
            "id": message_id,
            "content": question,
            "content_vector": question_embedding,
            "metadata": json.dumps({"sql_query": sql_query, "id": message_id})
        }
        
        # Upload to Azure Search
        result = search_client.upload_documents(documents=[document])
        
        if result[0].succeeded:
            log.info(f"Successfully added document {message_id} to AI Search.")
            return True
        else:
            log.error(f"Failed to add document {message_id}: {result[0].error_message}")
            return False
        
    except Exception as e:
        log.error(f"Failed to add document: {e}", exc_info=True)
        return False


def delete_feedback_document(message_id: str):
    """
    Deletes a document from the Azure AI Search index.
    
    Args:
        message_id: The ID of the document to delete
    """
    if not search_client:
        log.error("Search client not initialized. Cannot delete document.")
        return
    
    try:
        search_client.delete_documents(documents=[{"id": message_id}])
        log.info(f"Successfully deleted document {message_id} from AI Search.")
    except Exception as e:
        log.warning(
            f"Failed to delete document {message_id} "
            f"(it may not have existed): {e}"
        )


def search_similar_examples(query: str, k: int = 3) -> list[dict]:
    """
    Performs a vector similarity search to find similar question-SQL pairs.
    
    Args:
        query: The query text to search for
        k: Number of similar examples to return
    
    Returns:
        List of dictionaries containing 'question' and 'sql_query' keys
    """
    if not embeddings or not search_client:
        log.error("Embeddings or search client not initialized. Cannot perform search.")
        return []

    try:
        # Generate query embedding
        query_embedding = embeddings.embed_query(query)
        
        # Perform vector search
        results = search_client.search(
            search_text=None,
            vector_queries=[{
                "kind": "vector",
                "vector": query_embedding,
                "fields": "content_vector",
                "k": k
            }]
        )
        
        examples = []
        for result in results:
            # Parse metadata
            metadata_str = result.get('metadata', '{}')
            try:
                metadata = json.loads(metadata_str)
                if 'sql_query' in metadata:
                    examples.append({
                        "question": result.get('content', ''),
                        "sql_query": metadata['sql_query']
                    })
            except json.JSONDecodeError:
                log.warning(f"Could not parse metadata for document {result.get('id')}")
                continue
        
        log.info(f"Found {len(examples)} similar examples for query: '{query}'")
        return examples
        
    except Exception as e:
        log.error(f"Failed to search for similar examples: {e}", exc_info=True)
        return []