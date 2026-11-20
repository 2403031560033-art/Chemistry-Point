# CoachingOS — Known Limits (Version 1)

This document records the known, accepted product and platform limitations of CoachingOS Version 1 so institute administrators, teachers, and stakeholders have clear expectations.

## 1. YouTube Live & Recorded Lectures (D-12, D-14, D-15, D-16)
- **Unlisted links can be shared:** Live classes and recorded lectures use YouTube Unlisted streams/videos embedded via `youtube-nocookie.com`. Although CoachingOS restricts access to enrolled students and does not display raw YouTube links in the student UI, an unlisted YouTube video can still be shared outside CoachingOS if a viewer copies the video ID or opens it on YouTube.
- **YouTube may show ads or suggested videos:** Playback is powered by YouTube's standard `youtube-nocookie.com` iframe embed. YouTube controls ad playback and end-screen / related-video recommendations (`rel=0` limits suggestions to the same channel, not zero).
- **YouTube does not tell CoachingOS who watched or for how long:** CoachingOS records when a student presses **"Join class"** (`ClassJoin`, storing the first join timestamp) while a class is `LIVE`. Pressing "Join class" is attendance evidence for Phase 5 review — it does not prove how long the student watched or whether they stayed until the end.
- **No hand-raise, breakout rooms, or two-way video in Version 1:** Live classes are one-way broadcast streams from the teacher via YouTube Live. There is no built-in WebRTC / LiveKit two-way video, screen sharing from students, or in-app hand-raise in Version 1.

## 2. Authentication, Notifications & Files (Phases 1–3)
- **No email provider in Version 1 (D-02):** There are no self-service password reset or activation emails. Admin sets initial and reset passwords and users must change them at next login.
- **No Socket.IO / push server in Version 1 (D-26b):** Live class status and schedule updates refresh via TanStack Query polling (every 30–60 seconds).
- **No malware scanning or file version history in Version 1 (D-24, D-41):** Uploaded study materials are validated by real binary signatures (magic bytes/container markers) and size cap (25 MB) and stored in a private Supabase Storage bucket, but are not scanned by an antivirus engine. Replacing a file overwrites the previous object and is audit-logged.
