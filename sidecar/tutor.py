"""One interactive turn at a time. Model processes survive between turns."""

import asyncio
import base64
import json
import re
from contextlib import aclosing

from coaching import LANGUAGES, DualChannelParser, Turn, messages
from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from library import APPLE, CATALOG, TUTOR_MODELS, directory
from runtime import Runtime

MODELS = CATALOG | TUTOR_MODELS


def required(req):
    if req.kind == "mic":
        yield "silero"
        yield req.stt
    if req.kind != "replay":
        yield req.llm
    yield req.tts


def validate(req):
    for stage in ("stt", "llm"):
        spec = TUTOR_MODELS.get(getattr(req, stage), {})
        if spec.get("stage") != stage or req.language not in spec["languages"]:
            raise HTTPException(
                422, "Choose a compatible transcription and tutor model."
            )
    model = MODELS.get(req.tts, {})
    lang = req.language
    if (
        req.tts
        not in (
            "kokoro",
            "chatterbox",
            "qwen06",
            "qwen17",
            "fish-s2",
            "mms-ur",
            "piper",
        )
        or (
            lang not in model["languages"]
            and LANGUAGES[lang][0] not in model["languages"]
        )
        or req.voice not in model["voices"]
        or (req.tts == "piper" and not req.voice.startswith(lang + "_"))
        or (req.tts == "chatterbox" and req.voice != lang)
        or (req.tts == "kokoro" and req.voice[0] != {"es": "e", "fr": "f"}.get(lang))
    ):
        raise HTTPException(422, "Choose a voice for this language.")
    if req.kind != "mic" and not req.text.strip():
        raise HTTPException(422, "Enter a phrase.")


async def record(finish, auto_stop, send):
    import numpy as np
    import sounddevice as sd
    from mlx_audio.vad import load

    vad = load(str(directory(TUTOR_MODELS["silero"])))
    state = None
    blocks = []
    voiced = silence = 0
    loop = asyncio.get_running_loop()
    frames = asyncio.Queue()

    def callback(data, count, timestamp, status):
        loop.call_soon_threadsafe(frames.put_nowait, data[:, 0].copy())

    try:
        with sd.InputStream(
            samplerate=16000,
            channels=1,
            blocksize=512,
            dtype="float32",
            callback=callback,
        ):
            await send({"type": "status", "text": "Listening"})
            # Each frame covers 32 ms. Cap capture even when auto-stop is off.
            while len(blocks) < 1875 and not finish.is_set():
                block = await asyncio.wait_for(frames.get(), 3)
                blocks.append(block)
                prob, state = vad.feed(block, state)
                if prob.item() >= 0.5:
                    voiced += 1
                    silence = 0
                else:
                    silence += 1
                if len(blocks) % 4 == 0:
                    await send(
                        {
                            "type": "level",
                            "value": min(1.0, float(np.abs(block).mean()) * 25),
                        }
                    )
                if auto_stop and voiced >= 4 and silence >= 30:
                    break
                if not voiced and len(blocks) > 470:
                    break
    except (sd.PortAudioError, TimeoutError) as exc:
        raise RuntimeError(
            "Check the default microphone and allow Lingua Studio in System Settings › Privacy & Security › Microphone."
        ) from exc
    if not voiced:
        raise RuntimeError("No speech detected. Check your microphone and try again.")
    return base64.b64encode(np.concatenate(blocks).tobytes()).decode()


class Pipeline:
    def __init__(self):
        self.engines = {
            stage: Runtime("mlx", offline=True) for stage in ("stt", "llm", "tts")
        }
        self.loading = {}
        self.active = set()
        self.task = self.turn_id = self.finish = None

    async def close(self):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        for engine in self.engines.values():
            async with engine.lock:
                await engine.close()

    async def release(self, key):
        if key in self.active:
            raise HTTPException(409, "Finish this conversation turn first.")
        for engine in self.engines.values():
            if engine.active == key:
                async with engine.lock:
                    await engine.close()

    async def prepare(self, stage, key):
        engine = self.engines[stage]
        async with engine.lock:
            alive = engine.process and engine.process.returncode is None
        if engine.active != key or not alive:
            if key == "chatterbox":
                # mlx-audio's post_load_hook expects this exact repository in the
                # normal Hub cache. Only fetch model assets, never learner input.
                from huggingface_hub import snapshot_download
                from huggingface_hub.errors import LocalEntryNotFoundError

                files = ["model.safetensors", "config.json"]
                try:
                    await asyncio.to_thread(
                        snapshot_download,
                        "mlx-community/S3TokenizerV2",
                        allow_patterns=files,
                        local_files_only=True,
                    )
                except LocalEntryNotFoundError:
                    await asyncio.to_thread(
                        snapshot_download,
                        "mlx-community/S3TokenizerV2",
                        allow_patterns=files,
                    )
            await engine.load(MODELS[key])

    async def run(self, stage, key, payload):
        await self.loading[stage]
        engine = self.engines[stage]
        if engine.active != key:
            raise RuntimeError("The selected model was unloaded. Please retry.")
        await engine.lock.acquire()
        async with aclosing(engine.stream(payload)) as stream:
            async for frame in stream:
                yield frame

    async def respond(self, req, text, sentences, send):
        parser = DualChannelParser(text)
        async for data, _ in self.run(
            "llm", req.llm, {"messages": messages(req, text)}
        ):
            for event in parser.feed(data.decode()):
                if event["type"] == "tts_sentence":
                    await sentences.put(event["text"])
                else:
                    await send(event)
        if not parser.spoken:
            raise RuntimeError(
                "The tutor did not produce a spoken reply. Try again or switch tutor models."
            )
        await sentences.put(None)

    async def speak(self, req, sentences, send):
        while (sentence := await sentences.get()) is not None:
            voice = req.voice
            if sentence.startswith("[EN]"):
                sentence = sentence[4:].strip()
                voice = {
                    "kokoro": "af_heart",
                    "chatterbox": "en",
                    "piper": "en_US-ljspeech",
                }.get(req.tts, voice)
            if not sentence:
                continue
            first = True
            payload = {"input": sentence, "voice": voice, "speed": req.speed}
            try:
                if req.tts == "mms-ur" and not re.search("[\u0600-\u06ff]", sentence):
                    raise RuntimeError("MMS needs Urdu script.")
                async for data, rate in self.run("tts", req.tts, payload):
                    if first:
                        await send({"type": "tts_sentence", "text": sentence})
                        first = False
                    await send(
                        {
                            "type": "audio",
                            "rate": rate,
                            "pcm": base64.b64encode(data).decode(),
                        }
                    )
                if first:
                    raise RuntimeError("No audio returned.")
            except Exception as exc:  # noqa: BLE001 - preserve text when a voice fails
                if first:
                    await send({"type": "tts_sentence", "text": sentence})
                await send(
                    {"type": "warning", "text": f"Voice unavailable. {str(exc)[:180]}"}
                )

    async def produce(self, req, send):
        text = req.text.strip()
        if req.kind == "mic":
            await send({"type": "status", "text": "Opening microphone"})
            pcm = await record(self.finish, req.auto_stop, send)
            await send({"type": "status", "text": "Transcribing"})
            lang = None if req.mode == "guided" else req.language
            text = ""
            async for data, _ in self.run(
                "stt", req.stt, {"pcm": pcm, "language": lang}
            ):
                text += data.decode()
            if not text.strip():
                raise RuntimeError("No words recognized. Try another short phrase.")
        sentences = asyncio.Queue()
        if req.kind == "replay":
            await sentences.put(text)
            await sentences.put(None)
            await self.speak(req, sentences, send)
            return
        await send({"type": "transcript", "text": text[:1500]})
        # Independent workers let the voice begin while the LLM writes the card.
        async with asyncio.TaskGroup() as group:
            group.create_task(self.respond(req, text[:1500], sentences, send))
            group.create_task(self.speak(req, sentences, send))

    def start(self, req: Turn, updates):
        if not APPLE:
            raise HTTPException(400, "Practice needs an Apple Silicon Mac.")
        validate(req)
        if self.task and not self.task.done():
            raise HTTPException(409, "Finish the current turn first.")
        for key in required(req):
            if key in updates or not (directory(MODELS[key]) / ".complete").is_file():
                raise HTTPException(409, f"Download {MODELS[key]['name']} first.")
        self.active = set(required(req))
        self.turn_id = req.id
        self.finish = asyncio.Event()
        events = asyncio.Queue()

        async def run():
            # Overlap cold starts with recording. Await each stage only when
            # needed so a voice failure can still leave a usable transcript.
            self.loading = {
                stage: asyncio.create_task(self.prepare(stage, getattr(req, stage)))
                for stage in self.engines
                if getattr(req, stage) in self.active
            }
            try:
                await self.produce(req, events.put)
            except Exception as exc:  # noqa: BLE001 - convert worker errors to stream events
                while isinstance(exc, ExceptionGroup):
                    exc = exc.exceptions[0]
                await events.put(
                    {
                        "type": "error",
                        "text": str(exc)[:300] or "The local model stopped. Try again.",
                    }
                )

            finally:
                for load in self.loading.values():
                    load.cancel()
                await asyncio.gather(*self.loading.values(), return_exceptions=True)
                self.loading.clear()

        def done(_):
            # Also close the stream when cancelled before the coroutine started.
            if self.task is task:
                self.active.clear()
            events.put_nowait(None)

        task = self.task = asyncio.create_task(run())
        task.add_done_callback(done)

        async def stream():
            try:
                while (event := await events.get()) is not None:
                    yield json.dumps(event, ensure_ascii=False) + "\n"
            finally:
                task.cancel()

        return StreamingResponse(stream(), media_type="application/x-ndjson")

    async def control(self, turn_id, action):
        if turn_id == self.turn_id and self.task and not self.task.done():
            if action == "finish":
                self.finish.set()
            elif action == "cancel":
                self.task.cancel()
                await asyncio.gather(self.task, return_exceptions=True)
