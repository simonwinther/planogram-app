# Planogrammer

A small web app I made for restocking vending machines when I worked at PureGym.

For each period you take a photo of every machine, then draw or write on the photo how many of each product to fill. You can copy a planogram to the next period and share the marked-up photos. The interface is in Danish and made for phones.

No longer used or maintained.

## Running it

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

Or with Docker:

```bash
docker compose up -d --build
```

This runs on port 6769 and keeps the database and photos in a Docker volume.

Built with Next.js, TypeScript and SQLite.
