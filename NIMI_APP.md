# Moodist

Moodist is an ambient sound mixer for focus, study, writing, and calm on Nimi Desktop and Hosted Web. Layer over 80 built-in ambient sounds with independent volume sliders and gentle oscillation, use the built-in Pomodoro, Flowmodoro, countdown, breathing exercise, todo list, and notepad tools, compose custom soundscapes from a scene description with the **Nimi AI Soundscape Director**, optionally synthesize bespoke loopable ambient layers, and save your favorite mixes to your Nimi PC.

## First steps

1. Open Moodist to start listening immediately—no sign-in is required for Guest Preview. Click any sound tile (or **Play a mix** in the bottom toolbar) to start mixing right away.
2. Click **AI Director** in the bottom toolbar (or open the menu and choose **AI Soundscape Director**) to describe a vibe, setting, or task—for example, `"Late-night Tokyo used bookstore while coding with light rain outside"`.
3. Review the streamed soundscape mix and suggested focus ritual, then click **Apply Mix** to set the exact Moodist sound sliders and start playing immediately.
4. Optional: switch to the **Custom Layer** tab inside the AI Director to synthesize a custom loopable ambient audio layer (powered by your `sfx` model slot) and play it alongside Moodist's built-in sounds.
5. Open **Nimi PC Mixes** (inside **Your mixes** or the **AI Director** drawer) to save your current mix or reopen saved soundscapes stored on your Nimi PC.

## Models and configuration

AI routing and credentials are managed in Nimi Center on your Nimi PC. Moodist never stores third-party API keys.

- **AI Soundscape Director (`director`, required for AI mix direction):** Converts a natural-language mood, scene, or work session into a structured mix of Moodist's built-in sound IDs, volumes, and a suggested Pomodoro/focus ritual.
- **Custom Ambient Layer (`sfx`, optional):** Generates a bespoke loopable ambient sound texture via Nimi Runtime (`audio.sound_effect.generate`) that plays and loops in a dedicated mixer strip alongside built-in tracks.

## Data handling and storage

- **Guest Preview (before connecting Nimi):** Active sound selections, local presets, notes, todos, and preferences stay in browser `localStorage` and are **not** synced to your Nimi PC.
- **Nimi PC Saved Soundscapes (when connected):** Explicitly saved mixes and presets are stored in Nimi Runtime managed storage (`scope.client.storage`) under your connected Nimi account.
- **Strict guest isolation:** Guest local presets are never merged silently into a connected Nimi account. When connecting with existing guest presets, Moodist asks explicitly before importing them to your Nimi PC collection.
- **Disconnect, revocation, or sign-out:** In-flight AI streams and sound-effect jobs are cancelled immediately, cached Nimi PC mixes and custom session audio layers are cleared from memory, and Moodist clearly indicates when changes are stored only locally.

## Known limitations

- **Audio autoplay policy:** Browsers require a user click before audio playback starts; clicking **Apply Mix** or any sound/play control unlocks audio automatically.
- **Separate Desktop and Web partitions:** Nimi Desktop (`managed-web`) and Hosted Web (`web`) maintain separate Nimi Runtime storage partitions. Use Moodist's share-link export to copy a mix between environments.
- **Custom AI ambient layers:** Generated audio textures live in the current session unless saved as a soundscape preset reference; availability depends on configuring an `audio.sound_effect.generate` model in Nimi Center for the optional `sfx` slot.

## Help and source

- Adapted Nimi fork: https://github.com/nimiplatform/moodist
- Upstream Moodist project (MIT): https://github.com/remvze/moodist
- Issue tracker and support: https://github.com/nimiplatform/moodist/issues
