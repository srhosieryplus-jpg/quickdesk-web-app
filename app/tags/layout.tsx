import type { Viewport } from 'next'

// Colors the phone's status-bar area (time / battery) to match the Tags header
export const viewport: Viewport = {
  themeColor: '#d4913d',
  viewportFit: 'cover',
}

export default function TagsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
