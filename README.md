# CareerIQ

A polished, single-page CareerIQ prototype for:

- Company research
- Interview question generation
- Resume tailoring
- Job discovery
- Memory-driven job recommendations
- ATS resume checking

## Run it

Open `index.html` in a browser, or serve the folder with any static server.

## Setup

1. Open the app.
2. Click **Connect API**.
3. Paste your Gemini API key from Google AI Studio.
4. Fill in the shared role/company/location fields.
5. Switch between modules and generate outputs.
6. Use the **Reset memory** control if you want to clear saved preferences.

## Notes

- Your API key is saved in `localStorage` in the browser only.
- CareerIQ also saves recent searches, clicked jobs, and ATS history in `localStorage` so the app can recommend more relevant roles over time.
- ATS checking runs locally first and shows a score, missing keywords, and formatting risks even if the Gemini request fails.
- The app is fully static and does not require a build step.

New features:
- Saved jobs: you can save jobs from the Jobs page; saved jobs persist in localStorage and are viewable in the Jobs sidebar.
- Proactive recommendations: the home panel surfaces proactive suggestions based on saved jobs, recent searches, and job clicks.
- Cloud sync (optional): configure a cloud endpoint and token in the Cloud Sync modal to POST your local memory to a server for cross-device sync. The client will not sync unless you explicitly provide an endpoint.
