import type { Metadata, Viewport } from 'next'
import { Barlow_Condensed, Manrope } from 'next/font/google'
import './globals.css'

const barlow = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800', '900'],
  style: ['normal', 'italic'],
  variable: '--font-barlow',
  display: 'swap',
})

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-manrope',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'APEX//RACING — Vale Circuit GT Challenge',
  description:
    'APEX//RACING is a cinematic 3D circuit racing game: seven factory sports cars, six independent AI rivals and the golden-hour Vale Circuit. Chase the perfect lap.',
  applicationName: 'APEX//RACING',
  generator: 'v0.app',
  keywords: ['racing game', '3D racing', 'motorsport', 'Three.js', 'APEX Racing', 'Vale Circuit'],
  icons: {
    icon: [{ url: '/apex-icon.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    title: 'APEX//RACING — Vale Circuit GT Challenge',
    description: 'Seven cars. One technical Italian circuit at golden hour. Chase the perfect lap.',
    type: 'website',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  colorScheme: 'dark',
  themeColor: '#07080a',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${barlow.variable} ${manrope.variable} bg-background`}>
      <body className="antialiased">{children}</body>
    </html>
  )
}
