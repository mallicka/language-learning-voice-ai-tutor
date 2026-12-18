import asyncio
import json
from unittest.mock import AsyncMock

import library
import pytest
import server
from coaching import DualChannelParser, Turn, messages
from fastapi import HTTPException
from fastapi.testclient import TestClient

import tutor

NOTE = {
    "heard": "à la cinéma",
    "better": "au cinéma",
    "category": "gender",
    "rule": "Cinéma is masculine.",
}
SPEECH = "<speech>Super ! Qu’as-tu vu ?</speech>"
TEXT = "Je suis allé à la cinéma hier."


def turn(**kwargs):
    return Turn(
        **(
            {
                "id": "test",
                "language": "fr",
                "level": "B1",
                "mode": "guided",
                "stt": "cohere-nano",
                "llm": "qwen4",
                "tts": "kokoro",
                "voice": "ff_siwis",
                "speed": 1,
                "kind": "text",
                "text": TEXT,
            }
            | kwargs
        )
    )


def test_all_tag_boundaries_and_no_replay():
    reply = SPEECH + "<coach>" + json.dumps(NOTE) + "</coach>"
    for step in range(1, len(reply) + 1):
        parser = DualChannelParser(TEXT)
        events = []
        for i in range(0, len(reply), step):
            events.extend(parser.feed(reply[i : i + step]))
        assert events == [
            {"type": "tts_sentence", "text": "Super !"},
            {"type": "tts_sentence", "text": "Qu’as-tu vu ?"},
            {"type": "coach_card", "data": NOTE},
        ]
        assert parser.feed(reply) == []


@pytest.mark.parametrize(
    "bad",
    [
        "NONE",
        "{",
        "null",
        "[]",
        json.dumps(NOTE | {"extra": "x"}),
        json.dumps(NOTE | {"heard": "not spoken"}),
    ],
)
def test_silent_invalid_card(bad):
    parser = DualChannelParser(TEXT)
    assert len(parser.feed(SPEECH)) == 2
    assert parser.feed(f"<coach>{bad}</coach>") == []


def test_streams_before_analysis():
    parser = DualChannelParser("hola")
    assert parser.feed("<speech>¡Hola! ¿Cómo") == [
        {"type": "tts_sentence", "text": "¡Hola!"}
    ]
    assert parser.feed(" estás?</spe") == []
    assert parser.feed("ech><coach>NONE</coach>")[0]["text"] == "¿Cómo estás?"
    urdu = DualChannelParser("")
    assert len(urdu.feed("<speech>میں ٹھیک ہوں۔ آپ کیسے ہیں؟</speech>")) == 2


@pytest.mark.parametrize(
    "fields",
    [
        {"stt": "qwen4"},
        {"voice": "ef_dora"},
        {"language": "ur"},
        {"llm": "../bad"},
        {"tts": "fish-s1", "voice": "default"},
    ],
)
def test_incompatible_models_rejected(fields):
    with pytest.raises(HTTPException):
        tutor.validate(turn(**fields))


def test_history_and_prompt():
    req = turn(history=[{"user": "Salut", "reply": "Bonjour !"}], goal="Travel")
    prompt = messages(req, req.text)
    assert "French" in prompt[0]["content"] and "B1" in prompt[0]["content"]
    assert "Travel" in prompt[0]["content"]
    assert [m["role"] for m in prompt] == ["system", "user", "assistant", "user"]
    assert "Salut" not in str(messages(turn(), TEXT))


def test_streaming_route_and_replay(monkeypatch, tmp_path):
    monkeypatch.setattr(library, "MODELS", tmp_path)
    monkeypatch.setattr(library, "APPLE", True)
    monkeypatch.setattr(tutor, "APPLE", True)
    monkeypatch.setattr(server, "TOKEN", "test")
    monkeypatch.setattr(server, "tutor", tutor.Pipeline())
    calls = []

    async def fake(stage, key, payload):
        calls.append((stage, key, payload))
        if stage == "llm":
            yield b"<speech>Super ! ", 0
            # Grammar is unavailable until the first sentence has entered TTS.
            await asyncio.sleep(0)
            assert calls[-1][0] == "tts"
            yield (
                (
                    "Qu’as-tu vu ?</speech><coach>" + json.dumps(NOTE) + "</coach>"
                ).encode(),
                0,
            )
        elif stage == "tts":
            yield b"\x00\x01", 24000

    monkeypatch.setattr(server.tutor, "run", fake)
    monkeypatch.setattr(server.tutor, "prepare", AsyncMock())
    client = TestClient(server.app)
    req = turn()
    assert client.post("/tutor/turn", json=req.model_dump()).status_code == 401
    client.headers.update({"Authorization": "Bearer test"})
    assert client.post("/tutor/turn", json=req.model_dump()).status_code == 409
    for key in tutor.required(req):
        path = library.directory(tutor.MODELS[key])
        path.mkdir(parents=True)
        (path / ".complete").touch()
    result = client.post("/tutor/turn", json=req.model_dump())
    events = [json.loads(line) for line in result.iter_lines()]
    assert [e["type"] for e in events] == [
        "transcript",
        "tts_sentence",
        "audio",
        "coach_card",
        "tts_sentence",
        "audio",
    ]
    assert [x[2]["input"] for x in calls[1:]] == ["Super !", "Qu’as-tu vu ?"]
    calls.clear()
    client.post(
        "/tutor/turn",
        json=turn(kind="replay", speed=0.85, text=NOTE["better"]).model_dump(),
    )
    assert calls == [
        ("tts", "kokoro", {"input": "au cinéma", "voice": "ff_siwis", "speed": 0.85})
    ]


def test_interruption(monkeypatch, tmp_path):
    async def run():
        pipeline = tutor.Pipeline()
        started = asyncio.Event()

        async def fake(req, send):
            started.set()
            await asyncio.Event().wait()

        monkeypatch.setattr(pipeline, "produce", fake)
        monkeypatch.setattr(pipeline, "prepare", AsyncMock())
        monkeypatch.setattr(tutor, "APPLE", True)
        monkeypatch.setattr(tutor, "required", lambda req: ["kokoro"])
        monkeypatch.setattr(tutor, "directory", lambda m: tmp_path)
        (tmp_path / ".complete").touch()
        stream = pipeline.start(turn(), {})
        await started.wait()
        with pytest.raises(HTTPException):
            await pipeline.release("kokoro")
        await pipeline.control("stale", "cancel")
        assert not pipeline.task.cancelling()
        await pipeline.control("test", "cancel")
        assert [x async for x in stream.body_iterator] == []
        assert not pipeline.active
        await pipeline.close()

    asyncio.run(run())
