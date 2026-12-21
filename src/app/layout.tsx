import type { Metadata, Viewport } from 'next';
import { Outfit, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-display',
  display: 'swap',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-body',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'MediConnect | Affordable Healthcare Membership & Partner Benefits',
    template: '%s | MediConnect',
  },
  description:
    'Save on Pathology (30%), Radiology (20%), Cardiac (20%), and eligible Hospital/IPD Admissions (10%) at verified MediConnect partner facilities. Individual ₹499/yr | Family ₹999/yr.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0d9488',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${outfit.variable} ${plusJakarta.variable}`}>
      <body className="min-h-screen mc-bg-mesh font-sans text-slate-800 antialiased">
        {children}
      </body>
    </html>
  );
}
