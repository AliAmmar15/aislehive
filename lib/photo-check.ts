/** Photos are saved at up to this many pixels on the long side. Small invoice print stops being
 * readable below about 2,400, measured with samples/invoice-20-lines.html. */
export const PHOTO_LONG_SIDE = 3200
export const PHOTO_QUALITY = 0.85
/** In bytes. The server takes up to 4,000,000 once a photo is locked. */
export const LARGEST_PHOTO = 3_900_000

export type PhotoWarning = 'dark' | 'blurry' | 'small'

/** Looks at raw pixels (4 numbers each) and says what might make the print hard to read. */
export function checkPhoto(pixels: Uint8ClampedArray, width: number, height: number): PhotoWarning[] {
  const grey = new Uint8Array(width * height)
  const tones = new Uint32Array(256)
  for (let i = 0; i < grey.length; i++) {
    grey[i] = (pixels[i * 4] * 3 + pixels[i * 4 + 1] * 6 + pixels[i * 4 + 2]) / 10
    tones[grey[i]]++
  }
  // The paper is the brightest large area, so judge the light by that.
  let paper = 255
  for (let seen = 0; paper > 0 && (seen += tones[paper]) < grey.length / 5; paper--);

  // In sharp print, light turns to dark within a couple of pixels. In a blurry photo it takes many.
  const size = 32
  const steepness: number[] = []
  for (let top = 0; top + size < height; top += size) {
    for (let left = 0; left + size < width; left += size) {
      let low = 255, high = 0, step = 0
      for (let y = top; y < top + size; y++) {
        for (let x = left; x < left + size; x++) {
          const at = y * width + x
          low = Math.min(low, grey[at])
          high = Math.max(high, grey[at])
          step = Math.max(step, Math.abs(grey[at] - grey[at + 2]), Math.abs(grey[at] - grey[at + 2 * width]))
        }
      }
      if (high - low > paper * 0.3) steepness.push(step / (high - low))
    }
  }
  steepness.sort((a, b) => a - b)
  const sharp = steepness[Math.floor(steepness.length / 2)] ?? 0

  return [
    ...(paper < 120 ? ['dark' as const] : []),
    ...(sharp < SHARP_ENOUGH ? ['blurry' as const] : []),
    ...(Math.max(width, height) < 2000 ? ['small' as const] : []),
  ]
}
export const SHARP_ENOUGH = 0.5
