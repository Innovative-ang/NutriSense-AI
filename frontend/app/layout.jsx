import './globals.css';
import './details.css';
import './nutrition-ui.css';
import './theme-pro.css';

export const metadata = {
  applicationName: 'NutriSense AI',
  title: 'NutriSense AI — Smart Nutrition & Deficiency Screening',
  description: 'Track meals, analyze 15 macro & micronutrients, screen deficiency risks with ML + SHAP explanations, and generate personalized meal plans.',
  keywords: ['nutrition', 'diet planner', 'micronutrient deficiency', 'food diary', 'SHAP', 'health analytics'],
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icon.png',
    apple: '/nutrisense-logo.png',
  },
  openGraph: {
    title: 'NutriSense AI — Smart Nutrition & Deficiency Screening',
    description: 'AI-powered daily food diary, calibrated ML deficiency screening, lab report parser, and personalized 7-day Indian & global meal planning.',
    type: 'website',
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f766e',
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
