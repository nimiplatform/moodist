> **Independent Nimi adaptation** of [remvze/moodist](https://github.com/remvze/moodist)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

<div align="center">
  <img src="/assets/banner.png" alt="Moodist Logo Banner" />
  <h2>Moodist 🌲</h2>
  <p>Ambient sounds for focus and calm.</p>
  <a href="https://moodist.mvze.net">Visit <strong>Moodist</strong></a> | <a href="https://buymeacoffee.com/remvze">Buy Me a Coffee</a>
  <br/><br/>
  <div>
    <a href="https://gitviews.com/">
      <img src="https://gitviews.com/repo/remvze/moodist.svg" alt="Repo Views" />
    </a>
  </div>
</div>

---

## Features

- 84 curated ambient sounds you can layer into custom soundscapes.
- Smooth fade transitions on play/stop and sleep timer shutdown.
- Shareable mixes via URL with one-click import.
- Presets to save, rename, delete, and instantly reapply mixes.
- Built-in binaural beat and isochronic tone generators.
- Built-in breathing exercise, Pomodoro, countdown, todo, and notepad tools.
- Installable PWA with offline caching.
- Open-source and self-hostable with Docker.
- And much more!

## Self-Hosting

### 1. Run with Docker

```bash
docker run -d \
  --name moodist \
  -p 8080:8080 \
  ghcr.io/remvze/moodist:latest
```

The open:

```
http://localhost:8080
```

### 2. Run with Docker Compose

A `docker-compose.yml` is included at the project root.

Run:

```bash
docker compose up -d
```

Then open:

```
http://localhost:8080
```

## Contributing

Please check [CONTRIBUTING.md](CONTRIBUTING.md) file.

## Support Moodist

Please give a star if you liked this project.

You can also [Buy Me a Coffee](https://buymeacoffee.com/remvze) to help me maintain Moodist.

## License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

## Nimi Adaptation

- **Upstream repository:** https://github.com/remvze/moodist (MIT)
- **Upstream baseline commit:** `11c0be2200116a3635880d600fd6953899cc51a3` (`v3.1.1`)
- **Nimi fork:** https://github.com/nimiplatform/moodist (`nimi` branch)
- **Carriers:** `managed-web` (Nimi Desktop) and `web` (Hosted Web), `access_mode: guest-preview`, `app_id: io.github.nimiplatform.moodist`
- **Nimi capabilities:**
  - Single root `<nimi-shell>` with passive guest-preview startup and zero PWA Service Worker.
  - **AI Soundscape Director (`director`, `text.generate`):** streams natural-language moods/scenes into live multi-track Moodist mixes and focus rituals.
  - **Custom Ambient Layer (`sfx`, optional `audio.sound_effect.generate`):** synthesizes bespoke loopable ambient layers mixed alongside built-in tracks.
  - **Nimi PC Saved Soundscapes (`scope.client.storage`):** explicit save/load/delete on Nimi PC with strict guest-preset isolation and revocation cleanup.
  - All 91 built-in audio tracks preserved at original duration and optimized to fit within Nimi Desktop's 64 MiB unpacked `.nimiapp` bundle limit.

### Third-Party Assets

Some sounds used in this project are sourced from third-party providers and **are subject to different licenses**:

- Sounds licensed under the **Pixabay Content License**: [Pixabay Content License](https://pixabay.com/service/license-summary/)
- Sounds licensed under **CC0**: [Creative Commons Zero License](https://creativecommons.org/publicdomain/zero/1.0/)
