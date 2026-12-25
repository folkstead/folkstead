import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, PointerEvent } from "react";

const maxZoom = 4;

/** The crop square for a zoom and a position, as fractions of the upright image. `h` and `v` are percentages of the available travel. */
function cropFor(natural: { width: number; height: number }, zoom: number, h: number, v: number) {
  const shorter = Math.min(natural.width, natural.height);
  const size = 1 / zoom;
  const travelX = Math.max(0, 1 - (size * shorter) / natural.width);
  const travelY = Math.max(0, 1 - (size * shorter) / natural.height);
  return { x: (travelX * h) / 100, y: (travelY * v) / 100, size, travelX, travelY };
}

const fixed = (value: number) => value.toFixed(5);
const clamp = (value: number) => Math.min(100, Math.max(0, value));
const start = { zoom: 1, h: 50, v: 50 };

/**
 * A square crop of a chosen photo: a preview to drag, and sliders for the keyboard.
 * `query` is the crop as the upload's query string, once the image has loaded; `controls` draws the preview and sliders.
 */
export function usePhotoCrop(file: File | undefined, { disabled, onEdit, onInvalid }: {
  disabled: boolean;
  onEdit: () => void;
  onInvalid: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; h: number; v: number }>();
  const [picture, setPicture] = useState<{ file: File; url: string; natural?: { width: number; height: number } }>();
  const [position, setPosition] = useState(start);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPicture({ file, url });
    setPosition(start);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const current = file && picture?.file === file ? picture : undefined;
  const natural = current?.natural;
  const { zoom, h, v } = position;
  const crop = natural ? cropFor(natural, zoom, h, v) : undefined;
  const shorter = natural ? Math.min(natural.width, natural.height) : 1;

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!crop || disabled) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, h, v };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current;
    const side = frame.current?.getBoundingClientRect().width;
    if (!from || !natural || !crop || !side) return;
    // Dragging the photo one way moves the crop square the other way.
    const dx = -((event.clientX - from.x) / side) * crop.size * shorter / natural.width;
    const dy = -((event.clientY - from.y) / side) * crop.size * shorter / natural.height;
    if (crop.travelX > 0) setPosition((now) => ({ ...now, h: clamp(from.h + (dx / crop.travelX) * 100) }));
    if (crop.travelY > 0) setPosition((now) => ({ ...now, v: clamp(from.v + (dy / crop.travelY) * 100) }));
  }
  const endDrag = () => { drag.current = undefined; };
  const edit = (key: keyof typeof start) => (event: ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.target.value);
    setPosition((now) => ({ ...now, [key]: value }));
    onEdit();
  };

  const image = natural && crop ? {
    width: ((natural.width * zoom) / shorter) * 100 + "%",
    height: ((natural.height * zoom) / shorter) * 100 + "%",
    left: -((crop.x * natural.width * zoom) / shorter) * 100 + "%",
    top: -((crop.y * natural.height * zoom) / shorter) * 100 + "%",
  } : undefined;

  return {
    query: crop ? "x=" + fixed(crop.x) + "&y=" + fixed(crop.y) + "&size=" + fixed(crop.size) : undefined,
    /** How an image in a square frame shows the chosen crop, for a preview kept after the editor closes. */
    style: image,
    controls: <>
      <div ref={frame} className="photo-crop-frame" role="img" aria-label="Photo preview. Drag to move it, or use the sliders."
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
        {current && <img src={current.url} alt="" draggable={false} style={image}
          onLoad={(event) => {
            const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
            if (width > 0 && height > 0) setPicture({ ...current, natural: { width, height } });
            else onInvalid();
          }}
          onError={onInvalid} />}
      </div>
      <label className="photo-slider">Zoom
        <input type="range" min={1} max={maxZoom} step={0.05} value={zoom} disabled={!crop || disabled} onChange={edit("zoom")} />
      </label>
      <label className="photo-slider">Horizontal position
        <input type="range" min={0} max={100} step={1} value={h} disabled={!crop || disabled || crop.travelX === 0} onChange={edit("h")} />
      </label>
      <label className="photo-slider">Vertical position
        <input type="range" min={0} max={100} step={1} value={v} disabled={!crop || disabled || crop.travelY === 0} onChange={edit("v")} />
      </label>
    </>,
  };
}
