import './globals.css';
export const metadata = { title: 'Cabinet Package Tool', description: 'Parse, filter and export Mozaik cabinet production packages' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
