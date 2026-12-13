import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "衣境 weatherfit · 每日穿搭",
  description: "结合天气、日程和你的衣橱，选出今天能穿的一套。",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
