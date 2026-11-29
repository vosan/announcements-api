# Announcements API

A JSON API for an announcements board. Built from the [GoIT starter](https://github.com/BetterED-Neoversity/Boilerplate-REST-API-Nodejs).

## Run locally

Use Node.js 22.12 or later and PostgreSQL. Create an empty UTF-8 development database with a locale that supports case-insensitive Ukrainian text.

```sh
npm ci
cp .env.example .env
```

Set `DATABASE_URL` and `JWT_SECRET` in `.env`. You can generate a secret with `openssl rand -hex 32`.

```sh
npm run prisma:migrate
npm run prisma:generate
npm run dev
```

Swagger UI is at [localhost:3000/api-docs](http://localhost:3000/api-docs).

Send an access token as `Authorization: Bearer <accessToken>` to post, edit, delete, view your profile, or sign out. When it expires, send the refresh token to `POST /auth/refresh` and keep the new pair. The old refresh token becomes invalid.

## Run the checks

Use a separate PostgreSQL database with the same locale. Replace the connection string with the one for your test database.

```sh
export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/announcements_test
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
npm run typecheck
npm test
```
