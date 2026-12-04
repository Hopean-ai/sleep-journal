# Sleep Journal

A small web app for tracking sleep and recording dreams. It works on iPhone (add it to the home screen from Safari) and in a laptop browser.

Live at https://hopean-ai.github.io/sleep-journal/

- **Dreams:** write down dreams in the morning with mood, vividness, lucid flag and tags; search and filter them.
- **Apple Watch:** a Shortcut copies sleep from Apple Health; paste it under Sleep > Import Apple Watch sleep to see asleep time and stages.
- **Each night:** your bed/wake log, the watch's sleep (stages, time to fall asleep, % of time in bed asleep) and that morning's dream in one place.
- **Sleep:** tap *Going to bed* and *Got up*; add naps, past nights, and sleep the Apple Watch missed; see 7-day averages.
- No account or server: data is stored in the browser on each device, and works offline once opened.
- **Backup & settings** (sliders icon, top right) exports a `.json` backup and imports one on another device. Importing merges, so nothing is lost.

Plain HTML, CSS and JavaScript with no build step. To run it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
