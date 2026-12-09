/** @type {import('next').NextConfig} */
const nextConfig = {
  // keep these as plain Node packages (native module + pdf.js worker)
  serverExternalPackages: ['better-sqlite3', 'pdfjs-dist'],
};
export default nextConfig;
