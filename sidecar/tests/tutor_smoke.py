"""Real, offline Apple Silicon smoke check. No mic, speakers, or live learner data."""

import base64
import json
import sys
from pathlib import Path
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class SyntheticInput:
    """Feed real TTS samples through the same Silero path as microphone input."""

    def __init__(self, *, callback, **kwargs):
        self.callback = callback

    def __enter__(self):
        pcm = np.pad(self.audio, (5120, 32000))
        for i in range(0, len(pcm) - 511, 512):
            self.callback(pcm[i : i + 512, None], 512, None, None)
        return self

    def __exit__(self, *args):
        pass


def run(client, args):
    response = client.post("/tutor/turn", json=args)
    response.raise_for_status()
    events = [json.loads(line) for line in response.iter_lines()]
    for event in events:
        assert event["type"] not in ("warning", "error"), event
    audio = [evt for evt in events if evt["type"] == "audio"]
    assert audio, events
    return audio, events


def check(client, language, voice, phrase):
    urdu = language == "ur"
    args = {
        "id": "smoke",
        "language": language,
        "stt": "whisper-small" if urdu else "cohere-nano",
        "llm": "qwen4",
        "tts": "piper" if urdu else "kokoro",
        "voice": voice,
        "level": "A2",
        "mode": "guided",
        "kind": "replay",
        "text": phrase,
        "speed": 1,
    }
    audio, _ = run(client, args)
    pcm = b"".join(base64.b64decode(evt["pcm"]) for evt in audio)
    SyntheticInput.audio = resample_poly(
        np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768,
        16000,
        audio[0]["rate"],
    )
    with patch("sounddevice.InputStream", SyntheticInput):
        _, events = run(client, args | {"kind": "mic", "text": ""})
    assert any(e["type"] == "transcript" and e["text"] for e in events)
    assert any(e["type"] == "tts_sentence" for e in events)
    print(
        language,
        [e["text"] for e in events if e["type"] in ("transcript", "tts_sentence")],
        flush=True,
    )


if __name__ == "__main__":
    server.TOKEN = "isolated-test"
    with TestClient(
        server.app, headers={"Authorization": "Bearer isolated-test"}
    ) as client:
        check(client, "es", "ef_dora", "Hola, me llamo María. ¿Cómo estás?")
        check(
            client,
            "fr",
            "ff_siwis",
            "Bonjour, je m’appelle Marie. Comment allez-vous ?",
        )
        check(client, "ur", "ur_PK-fasih", "السلام علیکم، آپ کیسے ہیں؟")
