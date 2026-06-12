import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title:       'Cert Scanner — mTLS Certificate Monitor',
  description: 'Real-time mTLS certificate monitoring dashboard',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
