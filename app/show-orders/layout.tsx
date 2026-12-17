import type { Viewport } from 'next'

// Colors the phone's status-bar area (time / battery) to match the Show Orders header
export const viewport: Viewport = {
  themeColor: '#c9788d',
  viewportFit: 'cover',
}

export default function ShowOrdersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
