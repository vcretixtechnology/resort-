import localFont from "next/font/local";
import "./styles/base.css";
import "./styles/connected.css";
import "./styles/villas.css";
import "./styles/gallery.css";
import "./styles/chat.css";
import "./styles/admin.css";
import { brand, origin } from "./data";
// Loaded before anything else, with stand-ins of the same width, so nothing moves when they arrive
// Fraunces stands in for Canela and Inter Tight for Neue Haas Grotesk until their web licences are bought
const display = localFont({
  src: [
    {
      path: "../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-standard-normal.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-standard-italic.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  variable: "--fraunces",
  adjustFontFallback: false, // base.css has a stand-in as wide as the large letters
});
const sans = localFont({
  src: "../node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--inter",
  adjustFontFallback: "Arial",
});
export default function Layout({ children }) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* A script that fails while the page opens (seconds after an update, or a weak connection): load the page once more */}
        <script
          dangerouslySetInnerHTML={{
            __html: `addEventListener('error',e=>{try{if(e.target.tagName!=='SCRIPT'||!e.target.src.includes('/_next/')||document.readyState==='complete'||Date.now()-sessionStorage.getItem('again')<60000)return;sessionStorage.setItem('again',Date.now());setTimeout(()=>location.reload(),2500)}catch{}},true)`,
          }}
        />
        {/* The content comes in over the film when the home page is opened or loaded again (villas.css) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{const how=performance.getEntriesByType('navigation')[0]?.type;if(location.pathname==='/'&&!location.hash&&how!=='back_forward'&&(how==='reload'||!document.referrer.startsWith(location.origin+'/'))&&!matchMedia('(prefers-reduced-motion: reduce)').matches){document.documentElement.dataset.opening=''}}catch{}`,
          }}
        />
      </head>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Organization",
              name: brand,
              url: origin,
            }),
          }}
        />
        {children}
      </body>
    </html>
  );
}
