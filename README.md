# Signature Test by Ridge Rider — v5.16

[Launch the app](https://ridgerider2.github.io/signature-test/)

An independent, community-developed browser tool for Xert cyclists, built with assistance from ChatGPT. It guides riders through Xert's What's My Signature assessment using Xert's SDK for actual tests. This is a public review release, not an official Xert product or Partner App.

## Try the guided demonstration

Select **Try guided demonstration**. No Xert account, power meter or installation is required. The walkthrough compresses a full assessment into roughly one to two minutes of animation, plus reading time. Continue or replay phases at your own pace. Three example sprints illustrate the five-second countdown and skip option; the threshold phase illustrates the effort dial, increasing TP and bell cue. Results are illustrative and cannot be uploaded or exported as an activity.

## First-time setup for an actual assessment

1. Sign in to [My App on Xert Online](https://www.xertonline.com/integrations/myapp).
2. In My App Info, add `https://ridgerider2.github.io/signature-test/` under **Redirect** and save. Keep existing redirects. The trailing slash matters.
3. Enter your own My App ID (starts with `xa_`) in the Signature Test setup panel. Do not enter your `xk_` Client Key.
4. Select **Connect Xert** and authorize the requested access on Xert Online. You will return to the app.
5. Connect a Bluetooth cycling power meter. Optionally connect a Bluetooth heart-rate monitor. Select Start ride when ready.

After successful authorization the app remembers your App ID in this browser and hides the configuration panel. Use the settings icon to change it. A different browser/device or cleared site data may require setup again.

## Equipment and compatibility

Use a safe stationary cycling setup, a charged compatible Bluetooth power meter or trainer broadcasting Cycling Power Service, and a browser supporting Web Bluetooth over HTTPS. Recommended for actual assessments: Chrome or Edge on Windows or macOS, Chrome on Chromebook or Android, subject to hardware and OS support. iPhone and iPad are not supported for actual assessments, including Chrome on iOS, because standard iOS browsers lack Web Bluetooth. Safari is not supported for actual assessments. The guided demonstration does not require Bluetooth. Close other applications that monopolize the sensor connection. Fullscreen and screen wake lock depend on browser support. Enable sound cues and keep the app in the foreground.

## Assessment overview

- **Warm-up:** Ride easily until ready to begin.
- **Lower threshold:** Ten minutes, gradually increasing to an intensity at which you can talk comfortably without gasping; hold steady for the final three minutes.
- **Peak power:** Up to five maximal five-second sprints with recovery. Select a gear or resistance that avoids spinning out. The skip option is available after three sprints when permitted by the test.
- **Recovery:** Hydrate and recover fully before starting the threshold effort. Review the preliminary signature and Suggested Strategies.
- **Threshold:** Keep the TP value increasing until you can't. The effort dial shows proximity to MPA; purple and the bell indicate increases in estimated TP. Partially recover and repeat if you have more to give. Suggested Strategies can be reviewed before the ride or during recovery: stepped intervals, sustained long interval, or 30/15 intervals.
- **Cool-down and review:** Ride easily and review the estimated PP, TP, HIE and LTP.

This is a strenuous maximal-effort assessment. Test only when healthy, rested and accustomed to hard cycling. Stop for chest pain, dizziness or other unusual symptoms. Do not repeat the test the same day if dissatisfied with the result.

## Results, uploads and backups

Actual rides can be saved as FIT and raw JSON. A raw backup is downloaded at completion; retain local copies before uploading. Review results before choosing whether to upload. Upload without applying does not explicitly apply the test signature, but normal Xert analysis may still change your signature. Upload and apply requests Xert's signature application workflow. Server results may differ from the live estimate. Test Upload is an ordinary activity upload for troubleshooting, not a dedicated signature verification. Avoid duplicate uploads. The demonstration never uploads.

## Privacy and hosting

The app is hosted as static files on GitHub Pages. Actual authorization uses Xert OAuth with PKCE; the App ID is remembered in local browser storage and session authorization data is stored in the browser. Ride backups are stored locally; uploads go to Xert when requested. GitHub Pages serves the application files, not a ride-processing backend. The source is visible to visitors. Do not share your Client Key or post authorization tokens or private ride data in feedback.

## Public review and feedback

Please report your device, OS, browser, app version, sensor type and the phase or action involved. Screenshots are useful; redact credentials and personal information. Feedback on the guided demonstration, instructions, mobile layout, audio cues and actual test experience is welcome. This release is experimental; the dedicated signature-application workflow and all browser/device combinations have not been independently validated.

### v5.16 changes

- Removed redundant demonstration prompts; Suggested Strategies opens only on request during the demo.
- Threshold TP-increase message appears beside the dial, above the controls.
- Updated demo introduction and JavaScript cache version.

### v5.15 changes

- User Guide links in Setup and Review.
- Fullscreen controls hidden where unavailable; Bluetooth compatibility notice.
- Threshold effort status beside the dial.
- Shortened final effort in the 30/15 example chart.

### v5.14 changes

- Connection errors now appear beside the connection status in Setup.
- Suggested Strategies dialog heading clarifies that the strategies are for the threshold phase.

### v5.13 changes

- Compact illustrative power charts in Suggested Strategies.
- Revised metallic threshold increase bell and compact demo controls.
- Clear threshold status on the demonstration review screen.

### v5.11 changes

Three-sprint demonstration with explicit skip, synchronized phase titles and instructions, replay phase restoration, Suggested Strategies dialog accessible before testing and at threshold recovery, revised partial-recovery wording, and four extra seconds to read cool-down before automatic review.
