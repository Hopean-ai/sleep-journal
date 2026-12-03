# Dream Journal

A small web app for recording dreams in the morning. It works on iPhone (add it to the home screen from Safari) and in a laptop browser.

- No account or server: dreams are stored in the browser on each device.
- Works offline once opened.
- **Backup & settings** (sliders icon, top right) exports a `.json` backup and imports one on another device. Importing merges, so nothing is lost.

Plain HTML, CSS and JavaScript with no build step. To run it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
