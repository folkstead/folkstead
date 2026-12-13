"""Generates demo faces of people who do not exist with SDXL base 1.0 (CreativeML OpenRAIL++-M)."""
import os
import sys
import torch
from diffusers import StableDiffusionXLPipeline

OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else "out"
os.makedirs(OUT, exist_ok=True)

people = [
    ("mary-b", "62-year-old white woman with short silver hair"),
    ("kyle-g", "34-year-old white man with short brown hair and light stubble"),
    ("jan-g", "58-year-old white woman with shoulder-length blonde-grey hair and glasses"),
    ("john-c", "67-year-old Black man with a short grey beard"),
    ("debbie-n", "55-year-old white woman with curly auburn hair"),
    ("lisa-m", "44-year-old Latina woman with long dark wavy hair"),
    ("dylan-h", "40-year-old white man with short dark hair and a trimmed beard"),
    ("marisa-b", "36-year-old Latina woman with dark hair in a ponytail"),
    ("debbie-s", "68-year-old white woman with short white hair"),
    ("amber-a", "29-year-old Black woman with natural curly hair"),
    ("suzy-p", "50-year-old Korean woman with a black bob haircut"),
    ("carol-s", "72-year-old white woman with grey curly hair and glasses"),
    ("tina-h", "47-year-old Black woman with braided hair"),
    ("traci-g", "52-year-old white woman with straight light brown hair"),
    ("caitlyn-s", "27-year-old white woman with long red hair and freckles"),
    ("denise-s", "60-year-old Black woman with short grey natural hair"),
    ("diane-j", "65-year-old South Asian woman with grey-streaked hair pulled back"),
    ("gloria-c", "70-year-old Latina woman with silver hair"),
    ("julie-w", "38-year-old mixed-race woman with shoulder-length brown curly hair"),
    ("yuki-s", "33-year-old Japanese woman with straight black shoulder-length hair"),
]

prompt = ("candid close-up headshot photograph of a {who}, friendly natural smile, looking at the camera, "
          "head and shoulders, soft natural window light, plain softly blurred background, sharp focus, "
          "realistic skin texture, 85mm portrait photo")
negative = ("cartoon, illustration, painting, drawing, anime, 3d render, cgi, plastic skin, deformed, disfigured, "
            "blurry, text, watermark, logo, hands, multiple people, sunglasses, hat, frame, border")

only = set(sys.argv[2:])
seeds = [11, 23]

pipe = StableDiffusionXLPipeline.from_pretrained(
    os.environ.get("SDXL_PATH", "stabilityai/stable-diffusion-xl-base-1.0"), torch_dtype=torch.float16, variant="fp16", use_safetensors=True)
pipe.enable_model_cpu_offload()

for key, who in people:
    if only and key not in only:
        continue
    for seed in seeds:
        path = os.path.join(OUT, f"{key}-{seed}.png")
        if os.path.exists(path):
            continue
        image = pipe(prompt.format(who=who), negative_prompt=negative, width=1024, height=1024,
                     num_inference_steps=32, guidance_scale=6.0,
                     generator=torch.Generator("cpu").manual_seed(seed)).images[0]
        image.save(path)
        print("saved", path, flush=True)
