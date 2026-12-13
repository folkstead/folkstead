# Demo faces

The demo seed stores a face from this folder for each person listed in `../demo-faces.ts`, as that person's profile
photo in every community they belong to. A person whose file is missing keeps their initial.

The faces are of people who do not exist. They were generated for Folkstead on Dec 12, 2026 with
[Stable Diffusion XL base 1.0](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0) (revision
`462165984030d82259a11f4367a4eed129e94a7b`), whose
[CreativeML Open RAIL++-M license](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md)
allows commercial use and redistribution of its outputs. No stock or real photos were used.

`generate.py` made two candidates per person: fp16 weights, 1024 px, 32 steps, guidance 6, and seeds 11 and 23. One
candidate was picked for each person. Each pick then went through the server's own `encodePhoto` pipeline as a
centred square, so each file here is a 320 px WebP without metadata.

To regenerate, run `generate.py <output folder> [person keys]` with diffusers and PyTorch installed, then encode the
chosen images the same way. Keep the names in `../demo-faces.ts`.
