import type { Metadata, Viewport } from "next";
import { LangProvider, LangSwitch } from "@/components/Lang";
import "./globals.css";

export const metadata: Metadata = {
  title: "MusicScape",
  description: "풍경의 윤곽에서 음악을 찾습니다 · Finding music in the outline of a landscape · 在风景的轮廓中寻找音乐",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f1115",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <LangProvider>
          <LangSwitch />
          {children}
        </LangProvider>
      </body>
    </html>
  );
}
