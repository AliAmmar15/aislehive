import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@fontsource-variable/inter'
import '@fontsource-variable/plus-jakarta-sans'
import './globals.css'

export const metadata: Metadata = { title: 'AisleHive' }
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f4f7f5' }

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
