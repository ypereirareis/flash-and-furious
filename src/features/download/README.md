# Download module

One of the [feature modules](../../../README.md#feature-modules): active when `FEATURES` includes `download`
(or is `all`).

The photos of the gallery can be downloaded on the device that shows it: the tablet, or a phone or computer
logged in with the [password](../../../README.md#password) at `http://<host-ip>:3000/#gallery`.
**Off by default**: allow it in `/admin`, Download card. The change applies right away on the tablet.

- **Several photos**: in the gallery, **Select**, tap the photos (a tick shows the chosen ones; **Select all**),
  then **Download (3)**. **Cancel** or **Back** leaves the selection.
- **One photo**: open it, then **Download** at the bottom right of the viewer.

Each photo is a separate JPEG file, one after the other (no ZIP). The first time, the browser may ask to allow
downloading several files: accept it once on that device.

What is downloaded is the photo as shown in the gallery, at full quality: the full-size file of `photos/`, byte
for byte (not resized, not encoded again), with its frame, decorations, black & white or background. A photo
taken without any of them is downloaded as taken. The untouched originals (`photos/originals/`) are never
downloadable. A photo asked for right after the shot, while its full-size version is still being computed, is
sent once it is ready.

The downloads of a device in a row make one entry in the journal ("3 photos downloaded from the device
192.168.1.20"), a few seconds after the last one; switching the option on or off is journaled too.

Route: `GET /api/download/<name>.jpg` (403 when not allowed, 400 for a name that is not a photo of the gallery,
404 when it does not exist).

Tests: `tests/unit/` (the setting), `tests/functional/` (the file sent is the final one, byte for byte; refused
when off, without a session, or for anything but a photo of the gallery; module switched off).
