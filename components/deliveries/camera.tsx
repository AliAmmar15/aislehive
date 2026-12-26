'use client'
import { Camera as CameraIcon, TriangleAlert, X } from 'lucide-react'
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react'
import { checkPhoto, LARGEST_PHOTO, PHOTO_LONG_SIDE, PHOTO_QUALITY, type PhotoWarning } from '@/lib/photo-check'

type Props = {
  title: string
  /** Shared devices never offer files, because those come from the device's gallery. */
  sharedDevice: boolean
  onTake: (photo: Blob) => Promise<void>
  onClose: () => void
  onSkip?: (reason: string) => void
}
type State = 'starting' | 'live' | 'checking' | 'preview' | 'saving' | 'blocked' | 'none'

const warnings: Record<PhotoWarning, string> = {
  blurry: 'This looks blurry. Hold still and tap Retake.',
  dark: 'This looks dark. Turn on a light or move closer to one.',
  small: 'This camera’s picture is small. Get closer so the print is clear.',
}

function howToAllow() {
  const agent = navigator.userAgent
  if (/iPhone|iPad/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1)) {
    return ['Open the iPhone or iPad’s Settings app.', 'Tap Apps, then Safari, then Camera, and choose Ask or Allow.', 'Come back here and tap Try again.']
  }
  if (/Android/.test(agent)) {
    return ['Tap the icon to the left of the web address.', 'Tap Permissions, then Camera, and choose Allow.', 'Come back here and tap Try again.']
  }
  return ['Click the icon to the left of the web address.', 'Set Camera to Allow.', 'Come back here and click Try again.']
}

/** Draws a picture at the size we keep. This also drops hidden details such as location. */
async function prepare(source: ImageBitmap | HTMLVideoElement) {
  const [width, height] = source instanceof HTMLVideoElement
    ? [source.videoWidth, source.videoHeight] : [source.width, source.height]
  const scale = Math.min(1, PHOTO_LONG_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const paint = canvas.getContext('2d', { willReadFrequently: true })!
  paint.imageSmoothingQuality = 'high'
  paint.drawImage(source, 0, 0, canvas.width, canvas.height)
  const pixels = paint.getImageData(0, 0, canvas.width, canvas.height)
  const found = checkPhoto(pixels.data, canvas.width, canvas.height)
  const save = (quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  let photo = await save(PHOTO_QUALITY)
  // Very detailed pictures can pass the upload limit. The size in pixels matters more than this.
  for (let quality = 0.7; photo && photo.size > LARGEST_PHOTO && quality > 0.3; quality -= 0.15) photo = await save(quality)
  if (!photo) throw new Error('The photo came out empty')
  return { photo, found }
}

/** A camera inside the app, so no copy goes to the device's photo gallery. */
export function Camera({ title, sharedDevice, onTake, onClose, onSkip }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [state, setState] = useState<State>('starting')
  const [taken, setTaken] = useState<{ photo: Blob; url: string; found: PhotoWarning[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const stop = () => {
    for (const track of stream.current?.getTracks() ?? []) track.stop()
    stream.current = null
  }
  const closed = useRef(false)
  const start = useCallback(async () => {
    setState('starting')
    setError(null)
    try {
      if (!navigator.mediaDevices) return setState('none')
      const found = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      })
      // The person may have closed the camera while the phone was asking for permission.
      if (closed.current) return found.getTracks().forEach((t) => t.stop())
      stop()
      stream.current = found
      if (video.current) {
        video.current.srcObject = found
        await video.current.play().catch(() => {})
      }
      setState('live')
    } catch (failed) {
      setState((failed as Error).name === 'NotAllowedError' ? 'blocked' : 'none')
    }
  }, [])

  useEffect(() => {
    closed.current = false
    dialog.current?.showModal()
    start()
    return () => { closed.current = true; stop() }
  }, [start])
  // Phones stop the camera when the app goes to the background.
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === 'visible' && state === 'live' && !stream.current?.active) start()
    }
    document.addEventListener('visibilitychange', resume)
    return () => document.removeEventListener('visibilitychange', resume)
  }, [state, start])
  useEffect(() => () => { if (taken) URL.revokeObjectURL(taken.url) }, [taken])

  async function look(source: () => Promise<ImageBitmap | HTMLVideoElement>) {
    setState('checking')
    setError(null)
    // Lets "Checking the photo" appear before the work that keeps the screen busy.
    await new Promise((resolve) => setTimeout(resolve, 30))
    try {
      const { photo, found } = await prepare(await source())
      setTaken({ photo, found, url: URL.createObjectURL(photo) })
      stop()
      setState('preview')
    } catch {
      setError('That photo didn’t work. Try again.')
      if (stream.current) setState('live')
      else start()
    }
  }
  const shoot = () => look(async () => {
    // Some phones can take a sharper still than their video picture.
    const track = stream.current?.getVideoTracks()[0]
    const Still = (window as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto: () => Promise<Blob> } }).ImageCapture
    if (track && Still && /Android/.test(navigator.userAgent)) {
      try {
        const still = await createImageBitmap(await Promise.race([
          new Still(track).takePhoto(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Too slow')), 4000)),
        ]))
        if (Math.max(still.width, still.height) > Math.max(video.current!.videoWidth, video.current!.videoHeight)) return still
      } catch {}
    }
    return video.current!
  })
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) look(() => createImageBitmap(file))
  }
  function retake() {
    setTaken(null)
    start()
  }
  async function accept() {
    setState('saving')
    try {
      await onTake(taken!.photo)
    } catch (failed) {
      setError((failed as Error).message)
      setState('preview')
    }
  }

  const doubtful = !!taken?.found.length
  return (
    <dialog ref={dialog} className="camera" data-theme="dark" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header>
        <h2>{title}</h2>
        <button className="round" aria-label="Close camera" onClick={onClose}><X aria-hidden size={22} /></button>
      </header>

      <div className="viewfinder" hidden={state === 'blocked' || state === 'none'}>
        <video ref={video} playsInline muted hidden={!!taken} />
        {taken && <img src={taken.url} alt="The photo you just took" />}
        {(state === 'starting' || state === 'checking') && <p role="status">{state === 'starting' ? 'Starting the camera…' : 'Checking the photo…'}</p>}
      </div>

      {state === 'live' && (
        <footer>
          <p>Fit the whole page in view. Hold still.</p>
          <button className="shutter" aria-label="Take photo" onClick={shoot}><CameraIcon aria-hidden size={28} /></button>
        </footer>
      )}
      {taken && (
        <footer>
          {doubtful
            ? <div className="notice offline" role="alert"><TriangleAlert aria-hidden size={22} /><p>{taken.found.map((w) => warnings[w]).join(' ')}</p></div>
            : <p>Can you read the small print?</p>}
          <div className="actions">
            <button className={doubtful ? 'mint' : 'outline'} disabled={state === 'saving'} onClick={retake}>Retake</button>
            <button className={doubtful ? 'outline' : 'mint'} disabled={state === 'saving'} onClick={accept}>{doubtful ? 'Use it anyway' : 'Use photo'}</button>
          </div>
        </footer>
      )}
      {(state === 'blocked' || state === 'none') && (
        <section className="stack">
          <h2>{state === 'blocked' ? 'The camera is blocked' : 'No camera found'}</h2>
          {state === 'blocked'
            ? <ol className="numbered">{howToAllow().map((line) => <li key={line}>{line}</li>)}</ol>
            : <p>Check that this device has a camera and no other app is using it.</p>}
          <button className="mint" onClick={start}>Try again</button>
          {!sharedDevice && (
            <label className="button outline">Choose a photo file<input type="file" accept="image/*" className="hidden-input" onChange={choose} /></label>
          )}
          {onSkip && (
            <button className="outline" onClick={() => onSkip(state === 'blocked' ? 'The camera was blocked' : 'No camera was found')}>
              Continue without a photo
            </button>
          )}
        </section>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </dialog>
  )
}
