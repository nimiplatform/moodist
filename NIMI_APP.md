# Moodist

Moodist is an ambient sound mixer for focus, study, writing, and calm on Nimi Desktop and Hosted Web. Layer over 80 built-in ambient sounds with independent volume sliders and gentle oscillation, use the built-in Pomodoro, Flowmodoro, countdown, breathing exercise, todo list, and notepad tools, compose custom soundscapes from a scene description with the **Nimi AI Soundscape Director**, optionally synthesize bespoke loopable ambient layers, and save your favorite mixes to your Nimi PC.

## First steps

1. Open Moodist to start listening immediately—no sign-in is required for Guest Preview. Click any sound tile (or **Play a mix** in the bottom toolbar) to start mixing right away, and save named local presets in **Your mixes**.
2. Open the menu in the bottom toolbar and choose **AI Soundscape Director** (or press `Shift + A`) to describe a vibe, setting, or task—for example, `"Late-night Tokyo used bookstore while coding with light rain outside"`. Nimi Center opens on demand only when you run an AI or Nimi PC action while disconnected; cancelling keeps your playback and local presets intact.
3. Review the streamed soundscape mix and suggested focus ritual, then click **Apply Mix** to set the exact Moodist sound sliders and start playing immediately.
4. Optional: switch to the **Custom Layer** tab inside the AI Director to synthesize a custom loopable ambient audio layer (powered by your optional `sfx` model slot) and play it alongside Moodist's built-in sounds. Leaving `sfx` unconfigured never blocks sound mixing or the AI Director.
5. Open **Nimi PC Soundscapes** (inside **Your mixes** or the **AI Director** drawer) to explicitly save your current mix to your Nimi PC or reopen saved soundscapes.

## Models and configuration

AI routing and credentials are managed in Nimi Center on your Nimi PC. Moodist never stores third-party API keys.

- **AI Soundscape Director (`director`, required for AI mix direction):** Converts a natural-language mood, scene, or work session into a structured mix of Moodist's built-in sound IDs, volumes, and a suggested Pomodoro/focus ritual.
- **Custom Ambient Layer (`sfx`, optional):** Generates a bespoke loopable ambient sound texture via Nimi Runtime (`audio.sound_effect.generate`) that plays and loops in a dedicated mixer strip alongside built-in tracks.

## Data handling and storage

- **Guest Preview (local browser storage):** Active sound selections, named local presets (**Your mixes**), notes, todos, and preferences stay in browser `localStorage` and work without signing in or connecting a Nimi PC.
- **Nimi PC Saved Soundscapes (explicit opt-in):** Mixes are stored in Nimi Runtime managed storage (`scope.client.storage`) under your connected Nimi account only when you explicitly click **Save to Nimi PC**.
- **Strict guest isolation:** Guest local presets are never automatically uploaded or silently merged into your Nimi PC collection when you sign in or connect.
- **Transient disconnect vs. sign-out or revocation:** On a transient disconnect, in-flight AI jobs stop while your active playback, local presets, and loaded mixes remain intact. On sign-out or revocation, in-flight AI tasks are cancelled and cached Nimi PC mixes and custom session audio layers are cleared from memory, while your browser-local presets remain untouched.

## Known limitations

- **Audio autoplay policy:** Browsers require a user click before audio playback starts; clicking **Apply Mix** or any sound/play control unlocks audio automatically.
- **Separate Desktop and Web partitions:** Nimi Desktop (`managed-web`) and Hosted Web (`web`) maintain separate Nimi Runtime storage partitions. Use Moodist's share-link export to copy a mix between environments.
- **Custom AI ambient layers:** Generated audio textures live in the current session unless saved as a soundscape preset reference; availability depends on configuring an `audio.sound_effect.generate` model in Nimi Center for the optional `sfx` slot.

## Help and source

- Adapted Nimi fork: https://github.com/nimiplatform/moodist
- Upstream Moodist project (MIT): https://github.com/remvze/moodist
- Issue tracker and support: [Nimi Issues](https://github.com/nimiplatform/nimi/issues)
