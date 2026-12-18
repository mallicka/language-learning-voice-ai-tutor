# Local voice coaching

## Choosing a pipeline

The defaults share weights across profiles. Downloading Spanish and French together uses roughly 3.2 GB for models. Urdu reuses the tutor and adds about 800 MB for Whisper and Piper. Allow extra space for the managed Python environment and caches. Download sizes do not predict peak memory or latency.

| Stage | Options | When to use them |
| --- | --- | --- |
| Turn detection | [Silero VAD](https://huggingface.co/mlx-community/silero-vad) | All microphone turns use 16 kHz mono input and 32 ms frames. Automatic sending waits for about a second of silence. |
| Transcription | [Cohere 2 Nano](https://huggingface.co/mlx-community/cohere-transcribe-2.0-nano-8bit), [Cohere 2](https://huggingface.co/mlx-community/cohere-transcribe-2.0-6bit) | Spanish and French. Verbatim mode aims to retain hesitations. Recognition can still normalize mistakes. |
| Transcription | [Whisper Small](https://huggingface.co/mlx-community/whisper-small-mlx), [Whisper Turbo](https://huggingface.co/mlx-community/whisper-large-v3-turbo), [Qwen3 ASR](https://huggingface.co/mlx-community/Qwen3-ASR-0.6B-4bit) | Whisper supports all three coaches. Qwen3 ASR is offered for Spanish and French. Guided practice allows language detection. Other styles pass the target language explicitly. |
| Tutor | [Qwen3 4B Instruct](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit), [1.7B](https://huggingface.co/mlx-community/Qwen3-1.7B-4bit), [8B](https://huggingface.co/mlx-community/Qwen3-8B-4bit), [Qwen3.5 4B](https://huggingface.co/mlx-community/Qwen3.5-4B-4bit), [Gemma 3 4B IT](https://huggingface.co/mlx-community/gemma-3-4b-it-4bit) | Start with the 4B Instruct checkpoint. Try 1.7B when memory is tight. Larger models can increase response time. Structured output and language quality vary. |
| Voice | [Kokoro MLX](https://huggingface.co/mlx-community/Kokoro-82M-bf16) | Spanish Dora, Alex or Santa and French Siwis. English helper sentences use Heart. |
| Voice | [Piper](https://huggingface.co/rhasspy/piper-voices) | Local ONNX on CPU. Includes Mexican Spanish Ald, French Siwis, Urdu [Fasih](https://huggingface.co/rhasspy/piper-voices/blob/main/ur/ur_PK/fasih/medium/MODEL_CARD) and [Aegis Female](https://huggingface.co/rhasspy/piper-voices/blob/main/ur/ur_PK/aegis_female/medium/MODEL_CARD), and US English LJ Speech. Only these five models and their configs are downloaded. |
| Voice | [MMS Urdu](https://huggingface.co/facebook/mms-tts-urd-script_arabic) | CPU alternative for Urdu script only. The model is marked CC BY-NC 4.0. |
| Voice | [Qwen3-TTS](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit), [Chatterbox Multilingual](https://huggingface.co/mlx-community/chatterbox-multilingual-v3), [Fish S2](https://huggingface.co/mlx-community/fish-audio-s2-pro-8bit) | Try Qwen CustomVoice or Chatterbox for Spanish and French. Chatterbox needs a separate [S3 tokenizer](https://huggingface.co/mlx-community/S3TokenizerV2) in the Hugging Face cache, fetched on first use. Fish is the larger MLX alternative. Avoid it on memory-constrained machines. |

Review the upstream engine and voice terms before distribution, including [Piper](https://pypi.org/project/piper-tts/), the [French Siwis dataset credit](https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD), Gemma, MMS and Fish. No model weights are included inside the app bundle.

## How a turn works

The main window invokes a restricted Tauri command. Rust forwards the request to the existing authenticated loopback server. It keeps credentials out of the webview and sends the newline-delimited response back through an ordered Tauri channel. There is no additional listening port.

The sidecar validates the selected model IDs and speaker, then starts independent transcription, tutor and speech workers as needed. The prompt adapts to the selected level, language, goal and practice style. The parser in `sidecar/coaching.py` emits complete sentences from `<speech>` while the model is still generating. A separate worker synthesizes these in order. A valid `<coach>` note must quote a substring of the latest transcript and provide a replacement, a rule and a category. Invalid notes are dropped. The client schedules each spoken sentence against its Web Audio playback time.

The two catalogs are `sidecar/catalog.json` for reader voices and `sidecar/tutor_models.json` for additional practice assets. Rebuild the desktop app after changing either file. Inference uses local files. The original reader and tutor have separate processes, so unload unused models to conserve memory.

## Verification

Run `npm run build`, `cargo test --locked --manifest-path src-tauri/Cargo.toml` and the Python tests listed in the main README. Serve the Vite app and visit `/tests/practice.html` and `/tests/permissions.html` to run the mocked desktop UI checks. Read the page title for the result.

On Apple Silicon, install the default pipelines, then run `~/.tts-studio/.venv/bin/python sidecar/tests/tutor_smoke.py`. It synthesizes a learner sample, feeds it through the microphone callback with the hardware replaced, then exercises the real detector, recognizer, LLM and synthesizer in each language. It does not open a microphone or play audio. Physical input permissions, speaker output, Bluetooth devices and room noise require a live session.
