This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started
1. Start a docker instance of Postgres with the following command:

```bash
docker compose up -d
```
2. Run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```
# IMPORTANT NOTE:
# If you have a local instance of postgresql running, either use that in env.local # # or stop the local service to use the existing configured connection string
check the processes running on port 5432 with the following command:
lsof -nP -iTCP:5432 -sTCP:LISTEN

brew services list

brew services stop <postgresql>

3. Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


## ===================================
Notes for running on Ozone network [remember to run on the same network as the dev-env image]

check using:
docker network ls
docker network inspect <network-name>

 docker run -d \
  --name cert-scanner-db \
  --network  new-dev-env_default \
  -e POSTGRES_USER=certscanner \
  -e POSTGRES_PASSWORD=secret \
  -e POSTGRES_DB=certscanner \
  -p 5432:5432 \
  -v certscanner-data:/var/lib/postgresql/data \
  postgres:16

## ===================================

the PAT Token should have repo access and authorize SSO