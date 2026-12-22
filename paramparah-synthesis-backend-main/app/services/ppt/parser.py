"""Phase 1 — Parser: messages.json → list of Turn dicts."""

import json


def parse_conversation(file_path):
    with open(file_path, 'r', encoding='utf-8') as f:
        data = json.load(f)
    return parse_conversation_data(data)


def parse_conversation_data(data):
    messages = data.get('messages')
    if not isinstance(messages, list):
        raise ValueError('messages.json is missing a top-level "messages" array')

    turns = []
    pending_human = None

    for msg in messages:
        role = msg.get('role')
        if role == 'human':
            pending_human = msg
        elif role == 'ai':
            turns.append({
                'index':           len(turns),
                'question':        pending_human['content'] if pending_human else None,
                'summary':         msg.get('content', ''),
                'chart_data':      msg.get('chart_data') or None,
                'web_content':     msg.get('web_content') or None,
                'feedback_status': msg.get('feedback_status') or None,
                'created_at':      msg.get('created_at', ''),
            })
            pending_human = None

    return {
        'turns': turns,
    }
