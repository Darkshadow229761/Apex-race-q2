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
  title: 'APEX//RACING — GT Racing Simulator',
  description:
    'APEX//RACING is a cinematic 3D GT racing simulator by Aayushmaan Shah: fourteen grand touring cars, four Ligurian circuits, six independent AI rivals, career championship, time trial, free drive, garage and photo mode.',
  applicationName: 'APEX//RACING',
  authors: [{ name: 'Aayushmaan Shah' }],
  creator: 'Aayushmaan Shah',
  keywords: ['racing game', 'GT racing', 'simulator', 'motorsport', 'Three.js', 'APEX Racing'],
  icons: {
    icon: [{ url: '/apex-icon.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    title: 'APEX//RACING — GT Racing Simulator',
    description: 'Fourteen cars. Four circuits. One championship. Created and developed by Aayushmaan Shah.',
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
