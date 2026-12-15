/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Next.js garde par défaut 30 s les pages dynamiques déjà visitées dans le navigateur : revenir sur « Clients »
    // montrait alors d'anciens chiffres. 0 = toujours rechargé.
    staleTimes: { dynamic: 0, static: 30 }
  }
};

export default nextConfig;
