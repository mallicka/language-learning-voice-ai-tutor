"""Loaded only in isolated model workers. Each worker retains one set of weights."""

import base64

import numpy as np
from adapters.base import Adapter


class Transcriber:
    def __init__(self, key, path):
        self.key = key
        if key.startswith("whisper"):
            from mlx_whisper import transcribe

            self.whisper = transcribe
            self.path = str(path)
        else:
            from mlx_audio.stt import load

            self.model = load(str(path))

    def generate(self, req):
        samples = np.frombuffer(base64.b64decode(req["pcm"]), dtype="<f4")
        language = req["language"]
        if self.key.startswith("whisper"):
            result = self.whisper(
                samples,
                path_or_hf_repo=self.path,
                language=language,
                task="transcribe",
                temperature=0.0,
                condition_on_previous_text=False,
            )
            yield result["text"].strip()
        else:
            options = (
                {"transcript_mode": "verbatim"} if self.key.startswith("cohere") else {}
            )
            yield self.model.generate(
                samples, language=language, **options
            ).text.strip()


class Tutor:
    def __init__(self, key, path):
        from mlx_lm import load

        self.model, self.tokenizer = load(str(path))

    def generate(self, req):
        from mlx_lm import stream_generate
        from mlx_lm.sample_utils import make_sampler

        prompt = self.tokenizer.apply_chat_template(
            req["messages"],
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=False,
        )
        # Prefill the opening tag. Small models sometimes omit both tags in Urdu.
        prompt += "<speech>"
        yield "<speech>"
        for part in stream_generate(
            self.model,
            self.tokenizer,
            prompt=prompt,
            max_tokens=420,
            sampler=make_sampler(temp=0.35, top_p=0.9),
        ):
            yield part.text


class UrduVoice(Adapter):
    def load(self):
        import torch
        from transformers import VitsModel, VitsTokenizer

        torch.set_num_threads(2)
        self.tokenizer = VitsTokenizer.from_pretrained(
            str(self.path), local_files_only=True
        )
        self.model = VitsModel.from_pretrained(
            str(self.path), local_files_only=True
        ).eval()

    def generate(self, text, voice, reference, speed):
        import torch

        inputs = self.tokenizer(text, return_tensors="pt")
        if inputs.input_ids.shape[-1] < 2:
            raise ValueError("MMS requires Urdu script.")
        with torch.inference_mode():
            yield (
                self.model(**inputs).waveform[0].numpy(),
                self.model.config.sampling_rate,
            )


class Piper(Adapter):
    native_speed = True

    def load(self):
        self.paths = {
            file.stem.removesuffix("-medium"): file
            for file in self.path.rglob("*.onnx")
        }
        self.model = {}

    def generate(self, text, voice, reference, speed):
        from piper_tts import PiperVoice, SynthesisConfig

        if voice not in self.model:
            self.model[voice] = PiperVoice.load(self.paths[voice])
        speaker = self.model[voice]
        config = SynthesisConfig(length_scale=speaker.config.length_scale / speed)
        for chunk in speaker.synthesize(text, syn_config=config):
            yield chunk.audio_float_array, chunk.sample_rate
