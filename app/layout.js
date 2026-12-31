import { Hanken_Grotesk } from 'next/font/google';
import './globals.css';

const hanken = Hanken_Grotesk({ subsets: ['latin'] });

export const metadata = { title: 'Fun Facts · Checked facts for curious kids', description: 'Short, checked fun facts for readers aged 6 to 12' };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  return <html lang="en" className={hanken.className}><body>{children}</body></html>;
}
