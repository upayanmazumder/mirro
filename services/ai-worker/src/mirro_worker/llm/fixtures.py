from __future__ import annotations

import json
import re
from collections import Counter
from typing import Any, cast

from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    ToolCallPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo

WORD_RE = re.compile(r"[a-z0-9]+")
SENTENCE_RE = re.compile(r"[^.!?]+[.!?]?")
ACTION_WORDS = ("todo", "action", "should", "must", "need to", "will ")


def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    output = _fixture_for(_schema_title(info), _user_payload(messages))
    tool = info.output_tools[0]
    return ModelResponse(parts=[ToolCallPart(tool.name, output)])


def _schema_title(info: AgentInfo) -> str:
    schema = info.output_tools[0].parameters_json_schema
    title = schema.get("title")
    return title if isinstance(title, str) else ""


def _user_payload(messages: list[ModelMessage]) -> dict[str, Any]:
    for message in reversed(messages):
        if not isinstance(message, ModelRequest):
            continue
        for part in reversed(message.parts):
            if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                return _parse_payload(part.content)
    return {}


def _parse_payload(prompt: str) -> dict[str, Any]:
    start = prompt.find("{")
    end = prompt.rfind("}")
    if start >= 0 and end > start:
        try:
            parsed = json.loads(prompt[start : end + 1])
        except ValueError:
            parsed = None
        if isinstance(parsed, dict):
            return cast(dict[str, Any], parsed)
    return {"text": prompt}


def _fixture_for(title: str, payload: dict[str, Any]) -> dict[str, Any]:
    if title == "ClusterLabels":
        return _cluster_labels(payload)
    if title == "DiagramGraph":
        return _diagram_graph()
    if title == "BoardSummary":
        return _board_summary(payload)
    if title == "DesignCritique":
        return _design_critique(payload)
    if title == "VoiceNotes":
        return _voice_notes(payload)
    return {}


def _cluster_labels(payload: dict[str, Any]) -> dict[str, Any]:
    clusters = payload.get("clusters")
    labels: list[str] = []
    if isinstance(clusters, list):
        for index, raw_cluster in enumerate(cast(list[Any], clusters)):
            texts: list[str] = []
            if isinstance(raw_cluster, dict):
                cluster = cast(dict[str, Any], raw_cluster)
                raw = cluster.get("texts", cluster.get("text", []))
                if isinstance(raw, list):
                    texts = [str(item) for item in cast(list[Any], raw)]
                elif isinstance(raw, str):
                    texts = [raw]
            labels.append(_label_from_texts(texts, index))
    if not labels:
        labels = [_label_from_texts([str(payload.get("text", ""))], 0)]
    return {"labels": labels}


def _label_from_texts(texts: list[str], index: int) -> str:
    counts: Counter[str] = Counter()
    for text in texts:
        for word in WORD_RE.findall(text.lower()):
            if len(word) >= 3 and not word.isdigit():
                counts[word] += 1
    terms = [
        word for word, _ in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    ]
    label = " ".join(terms[:3]).title() if terms else f"Theme {index + 1}"
    return label[:40]


def _diagram_graph() -> dict[str, Any]:
    return {
        "nodes": [
            {"id": "client", "label": "Client", "kind": "client", "group": None},
            {"id": "api", "label": "API", "kind": "service", "group": "Backend"},
            {"id": "worker", "label": "Worker", "kind": "service", "group": "Backend"},
            {"id": "db", "label": "Database", "kind": "datastore", "group": "Backend"},
            {"id": "queue", "label": "Queue", "kind": "queue", "group": "Backend"},
        ],
        "edges": [
            {"source": "client", "target": "api", "label": "HTTPS"},
            {"source": "api", "target": "worker", "label": "Jobs"},
            {"source": "worker", "target": "db", "label": "Reads and writes"},
            {"source": "worker", "target": "queue", "label": "Publishes"},
        ],
    }


def _board_summary(payload: dict[str, Any]) -> dict[str, Any]:
    raw = payload.get("texts", payload.get("text", ""))
    text = (
        " ".join(str(item) for item in cast(list[Any], raw))
        if isinstance(raw, list)
        else str(raw)
    )
    sentences = [part.strip() for part in SENTENCE_RE.findall(text) if part.strip()]
    summary_words = " ".join(sentences).split()[:120]
    summary = " ".join(summary_words).strip() or "The board has no notes yet."
    key_points = [sentence[:200] for sentence in sentences[:6]]
    action_items = [
        sentence[:200]
        for sentence in sentences
        if any(word in sentence.lower() for word in ACTION_WORDS)
    ][:20]
    return {"summary": summary, "key_points": key_points, "action_items": action_items}


def _design_critique(payload: dict[str, Any]) -> dict[str, Any]:
    objects = payload.get("objects")
    findings: list[dict[str, Any]] = []
    if isinstance(objects, list):
        for raw_item in cast(list[Any], objects):
            if not isinstance(raw_item, dict):
                continue
            item = cast(dict[str, Any], raw_item)
            text = str(item.get("text", "")).strip()
            if not text:
                continue
            findings.append(
                {
                    "body": f"Consider clarifying this note: {text[:80]}",
                    "object_id": item.get("id")
                    if isinstance(item.get("id"), str)
                    else None,
                    "anchor_x": _number(item.get("x")),
                    "anchor_y": _number(item.get("y")),
                }
            )
            if len(findings) == 12:
                break
    if not findings:
        findings = [
            {
                "body": "The board has no notes yet. Add the main ideas first.",
                "object_id": None,
                "anchor_x": 0.0,
                "anchor_y": 0.0,
            }
        ]
    return {"findings": findings}


def _voice_notes(payload: dict[str, Any]) -> dict[str, Any]:
    transcript = str(payload.get("transcript", payload.get("text", "")))
    sentences = [
        part.strip() for part in SENTENCE_RE.findall(transcript) if part.strip()
    ]
    notes = [sentence[:140] for sentence in sentences][:12]
    if not notes:
        notes = ["No speech was detected."]
    return {"notes": notes}


def _number(value: Any) -> float:
    if isinstance(value, int | float):
        return max(-1e7, min(1e7, float(value)))
    return 0.0
