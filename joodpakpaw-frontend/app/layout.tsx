import type { Metadata, Viewport } from 'next'
import './globals.css'
import { afacad, baloo2, sarabun, prompt } from './fonts'
import { AppShell } from '@/app/_components/AppShell'

export const metadata: Metadata = {
  title: 'JoodPakPaw — Trusted Pet Boarding & Homestay',
  description:
    "Find verified, pet-safe boarding hotels, homestays, and resorts across Thailand tailored to your pet's species, size, and energy level.",
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body
        className={`${afacad.variable} ${baloo2.variable} ${sarabun.variable} ${prompt.variable} bg-white`}
      >
        <AppShell>{children}</AppShell>
      </body>
    </html>
  )
}
