import type { Metadata, Viewport } from 'next';
import { Outfit, Plus_Jakarta_Sans } from 'next/font/google';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { ReactiveCursorGlow } from '@/components/reactive/ReactiveFX';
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

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('mc_taste')||'clinical-aurora';var p=localStorage.getItem('mc_pattern')||'auto';var f=localStorage.getItem('mc_fx');var rm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;if(f!=='calm'&&f!=='full')f=rm?'calm':'full';var okT=['clinical-aurora','comic-halftone','risograph-manga','midnight-cyber','sunset-coral','emerald-bento','royal-violet','editorial-newsprint','liquid-pearl','high-contrast-aaa'];var okP=['auto','dots','halftone','risograph','speedburst','grid','mesh','none'];if(okT.indexOf(t)===-1)t='clinical-aurora';if(okP.indexOf(p)===-1)p='auto';var d=document.documentElement;d.setAttribute('data-taste',t);d.setAttribute('data-pattern',p);d.setAttribute('data-fx',f);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-taste="clinical-aurora"
      data-pattern="auto"
      data-fx="full"
      suppressHydrationWarning
      className={`${outfit.variable} ${plusJakarta.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen mc-bg-canvas font-sans antialiased">
        <ThemeProvider>
          <ReactiveCursorGlow />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
