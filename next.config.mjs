/** @type {import('next').NextConfig} */
// STATIC_EXPORT=1 builds a server-less copy (sample data + "open folder" in the browser)
// for GitHub Pages. The API routes are removed in that build; see .github/workflows/pages.yml.
const isStatic = process.env.STATIC_EXPORT === '1';
const basePath = process.env.BASE_PATH || '';

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // The README sends people to http://127.0.0.1:3333; the dev server only trusts
  // "localhost" by default and would block its own scripts on that address.
  allowedDevOrigins: ['127.0.0.1'],
  ...(isStatic ? { output: 'export', basePath, images: { unoptimized: true }, trailingSlash: true } : {}),
  env: { NEXT_PUBLIC_STATIC: isStatic ? '1' : '' },
};
export default nextConfig;
