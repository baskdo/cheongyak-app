import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '청약홈 요약_MarU',
  description: '아파트 청약 공고, 요약된 정보로 빠르게 확인하세요.',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ko">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800;900&family=Rajdhani:wght@600;700&family=Barlow+Condensed:wght@500&family=Space+Grotesk:wght@700&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  )
}
