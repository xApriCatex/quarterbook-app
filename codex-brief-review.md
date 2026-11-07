You are the outside reviewer for Quarterbook, a UK iPhone app for sole traders keeping Making Tax Digital quarterly records (Expo/React Native, code in src/). Read-only: change no files.

Spec: SPEC.md. The checklist the app has been tested against: ../APP-CHECKLIST.md.
Recent work: launch when the saved records can't be opened (store.ts, db.native.ts), damaged settings counted, midnight rollover (clock.ts), double-tap guard (ui.tsx), undo after restore, a privacy screen.

Find real defects a user or App Review would hit:
- lost or wrong money figures (pence, quarter boundaries 6 Apr / 5 Jul / 5 Oct / 5 Jan, tax-year edges);
- data loss on save, restore, delete or export;
- crashes or states that never end;
- VoiceOver gaps;
- wording that promises what the app does not do (it does not file to HMRC);
- anything the spec promises that the app does not do.
Skip style opinions.

For each finding give: file:line, what goes wrong for the user, how to reproduce it, and severity (high/medium/low). Most severe first, at most 12 findings, under 500 words. If you find nothing real, say so.
