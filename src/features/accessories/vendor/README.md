# Face detection: pico

Copied as published, not modified:

| File | From | Licence |
|---|---|---|
| `pico.js` | <https://github.com/nenadmarkus/picojs> (commit `afffa50ec4134a47005f2cbf8112eaa69f65f37e`), Nenad Markus | MIT (stated in the file and in the project's readme) |
| `facefinder` | <https://github.com/nenadmarkus/pico>, `bench/cascades/facefinder` (commit `6ed0feb156a66965b0383fa0e1f5cf2573239567`), Nenad Markus | MIT (the project moved to the MIT licence in 2016), `LICENSE.pico` |

pico ("Pixel Intensity Comparison-based Object detection"): N. Markus, M. Frljak, I. S. Pandzic, J. Ahlberg,
R. Forchheimer, *Object Detection with Pixel Intensity Comparisons Organized in Decision Trees*, 2013
(<https://arxiv.org/abs/1305.4537>). A cascade of small decision trees, each comparing the brightness of two
pixels: no neural network. `facefinder` is the cascade trained by its author to find faces seen from the front.

`pico.js` defines a global `pico`: `../faces.js` runs it in its own context (node `vm`).
