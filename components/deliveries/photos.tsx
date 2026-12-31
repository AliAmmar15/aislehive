'use client'
import { Camera as CameraIcon, FileCheck } from 'lucide-react'
import { useState } from 'react'
import { canOpenPhotos } from '@/lib/delivery-types'
import { sent } from '@/lib/device/outbox'
import type { Frame, Shown, Tools } from './app'
import { Camera } from './camera'
import { Back, Steps } from './parts'

/** Where a photo is, without showing it. */
export function photoPlace(shown: Shown, photoId: string) {
  if (shown.record?.savedPhotos.includes(photoId) || sent.has(photoId)) return 'Saved'
  return shown.waitingPhotos.has(photoId) ? 'On this device, waiting to upload' : 'Still on its way from another device'
}

export function PhotosStep({ tools, frame, shown }: { tools: Tools; frame: Frame; shown: Shown }) {
  const { delivery, id } = shown
  const [camera, setCamera] = useState<{ replaces: string | null } | null>(delivery.pages.length || delivery.noPhoto ? null : { replaces: null })
  const next = () => tools.go({ d: id, step: 'lines' })

  async function take(photo: Blob) {
    const photoId = await tools.addPhoto(id, photo)
    await tools.add(id, { kind: 'page', data: { photoId, replaces: camera!.replaces } })
    setCamera(null)
  }
  async function skip(reason: string) {
    await tools.add(id, { kind: 'no_photo', data: { reason } })
    setCamera(null)
    next()
  }

  const has = delivery.pages.length > 0
  return frame({
    title: 'Photograph the invoice',
    subtitle: `${delivery.vendor}. Take every page.`,
    back: <Back onClick={() => tools.go({ d: id })} />,
    footer: has || delivery.noPhoto
      ? <button className="primary" onClick={next}>Next: enter the lines</button>
      : <button className="primary" onClick={() => setCamera({ replaces: null })}>Take a photo</button>,
    children: (
      <>
        <Steps at={1} />
        {has && (
          <ul className="list">
            {delivery.pages.map((page, i) => (
              <li key={page.photoId}>
                <div className="with-icon"><span className="check"><FileCheck aria-hidden size={15} strokeWidth={2.2} /></span>
                  <div><strong>Page {i + 1}</strong><span>{photoPlace(shown, page.photoId)}</span></div>
                </div>
                <button aria-label={`Retake page ${i + 1}`} onClick={() => setCamera({ replaces: page.photoId })}>Retake</button>
              </li>
            ))}
          </ul>
        )}
        {(has || delivery.noPhoto) && (
          <button onClick={() => setCamera({ replaces: null })}><CameraIcon aria-hidden size={20} className="in-button" />{has ? 'Add another page' : 'Take a photo'}</button>
        )}
        <p className="note">
          Photos lock as soon as you save them.{' '}
          {canOpenPhotos(tools.person) ? 'Open them from the delivery’s page.' : 'Keep the paper invoice handy for the next step.'}
        </p>
        {camera && (
          <Camera
            title={camera.replaces ? 'Retake the page' : `Page ${delivery.pages.length + 1}`}
            sharedDevice={tools.person.sharedDevice} onTake={take} onClose={() => setCamera(null)}
            onSkip={has ? undefined : skip}
          />
        )}
      </>
    ),
  })
}
