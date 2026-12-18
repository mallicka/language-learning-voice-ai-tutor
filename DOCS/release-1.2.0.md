## Lingua Studio for Apple Silicon Macs

Start a Spanish, French or Urdu conversation with a local voice coach. Create separate coaches for different goals, choose a level from A1 to C2, and switch between guided conversation, immersion and pronunciation practice.

- Choose the transcription model, language model, voice and speaking rate for each coach.
- Hear replies sentence by sentence while corrections appear silently beside the transcript.
- Replay corrected phrases at 0.85× speed and export saved cards as JSON.
- Share downloaded models across profiles. Each coach keeps its own conversation history and review deck.

## Installation

Download the **macOS arm64** disk image or ZIP. Drag **Lingua Studio** into Applications, then open it. The app has a local ad hoc signature. It has no Apple Developer ID signature or notarization, so macOS may block launch. SHA-256 checksums are provided for both downloads.

The first launch needs internet access to install the Python runtime. Choose a coach and select **Download models**. Spanish and French share about 3.2 GB of model files. Urdu adds about 800 MB. Allow additional space for the runtime and caches. Model weights are downloaded separately and have their own license terms.

Select **Speak** and grant microphone access, or type a message. The first response can take longer while the models load. Pronunciation practice uses spoken examples and transcripts. It does not score accents or individual sounds.

This build targets Apple Silicon Macs. No Windows or Intel Mac build is included.
