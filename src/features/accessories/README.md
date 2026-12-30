# Accessories module

One of the [feature modules](../../../README.md#feature-modules): active when `FEATURES` includes `accessories`
(or is `all`).

Hats, beards, glasses… on the faces of the photo. **Off by default**: switch it on in `/admin`, "Accessories on
the faces" card, and tick the groups offered to the guests. On the tablet, an **Accessories** button opens the
choice: a group, **Mix** (a bit of every group offered) or **None**. By default the choice is only for the
next photo: once it is taken, the button is back to **None**. With "Reset the accessories after each photo"
turned off in /admin, the choice stays from one photo to the next and is remembered on the tablet.
Every face found on the photo then gets one accessory of the group, drawn at its size and following the tilt of
the head; in a group, nobody gets the same accessory while the group has enough of them.

Groups: Party, Superheroes, Beards & moustaches, Funny glasses, Hats, Animals, Pirates, Royalty, Christmas,
Halloween, New Year's Eve (4 to 6 accessories each, `art/<group>/`).

The accessories are put on the people: before the frame and the decorations, after the green screen; on a black &
white photo they turn grey with it. The original stays untouched in `photos/originals/`.

## Finding the faces, without a neural network

[pico](vendor/README.md) (MIT): a cascade of small decision trees comparing the brightness of two pixels, the kind
of detector compact cameras used. Everything runs in the app, nothing is sent anywhere.

- The faces are looked for on a grey copy of the photo, 1024 px wide, also turned by ±24° (tilted heads); the tilt
  of each face is then measured by trying the cascade at angles from -36° to 36°.
- They are looked for once, on the tablet version; the faces found are kept with the photo, so the full-size
  version gets the same accessories at the same places (also after a restart).
- About 1 s per photo on a PC, a few seconds on a Raspberry Pi.

Limits: faces seen from the side (more than about a three-quarter view), heads tilted more than ~40°, faces
smaller than ~4 % of the photo's height, faces partly hidden, may be missed. Then they simply get no accessory;
the journal tells how many faces got one ("Photo taken: Pirates accessories (3 faces)").

## Adding an accessory

Drop an SVG into a group's folder (`art/<group>/<name>.svg`): it is offered at once. It is drawn in "face units":
the square the face is found in goes from (0, 0) to (100, 100).

| Point | Position |
|---|---|
| eyes | (30, 41) and (70, 41) |
| bottom of the nose | y 63 |
| mouth | y 79, about 36 wide |
| chin | y 105 |
| hairline / where a hat sits | y 5 to 15 |
| top of the skull | y -15 |
| sides of the head | x -8 and 108 |

Its `viewBox` is its own extent in those units (used for the previews). `id`s inside a drawing are made unique when
it is drawn several times.

Tests: `tests/unit/` (faces found on public-domain group photos, see `tests/fixtures/SOURCES.md`; tilt; one
accessory per face; settings), `tests/functional/` (chosen on the tablet, the same on the screen and full-size
versions, refused choices, module switched off).
