import "./globals.css";

export const metadata = { title: "Morning shelf report", description: "How the brand showed up in QuickShelf search" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
