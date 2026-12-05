# wtfimma

A self-hosted app for tracking where your money goes. Import statements from
your bank accounts, tag the transactions, and see what you spent each month.

## Features

- **Imports from any bank.** Each account has a small JavaScript import script
  that reads that bank's CSV, spreadsheet or PDF statements. New accounts start
  with a guide you can hand to an AI assistant along with a sample file. Scripts
  run in a sandboxed browser worker with no network access, and you review
  every transaction before it's saved.
- **Tags and rules.** Organize tags into a tree, and let rules tag new
  transactions automatically.
- **Spending overview.** See each month's total compared with the month
  before, plus a breakdown by tag.
- **Multiple users.** The first user, created on the setup screen, is an admin
  and can add other users. Each user has their own data.

## Running it locally

You need Node.js and Docker.

```bash
npm install
cp .env.example .env
npm run db:up   # starts PostgreSQL in Docker
npm run dev
```

Open http://localhost:3000 and create the first user. The app creates its
database tables on first start.

`npm run db:down` stops the database and keeps its data. `npm run db:reset`
wipes all data.

The Docker database is for development only. To run the app elsewhere, set
`DATABASE_URL` to your own PostgreSQL database, then run `npm run build` and
`npm start`.

## Docker image

The `Dockerfile` builds a production image. Run it with `DATABASE_URL` set,
and it serves the app on port 3000:

```bash
docker run -p 3000:3000 -e DATABASE_URL=postgres://... registry.itayvak.com/wtfimma
```

Each push to `main` builds the image in Woodpecker CI (`.woodpecker.yml`) and
pushes it to `registry.itayvak.com/wtfimma`, tagged `latest` and with the
8-character commit SHA.

## Built with

Next.js, React, PostgreSQL, [AnvilUI](https://www.npmjs.com/package/anvilui)
and Recharts.
