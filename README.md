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

## Add a photo to an announcement

Set the three Cloudinary variables listed in `.env.example` to enable photo uploads. Send `multipart/form-data` to `POST /announcements` or `PATCH /announcements/:id`, with the file in the `photo` field. JPEG, PNG, WebP, and GIF files up to 5 MiB are accepted. Use the same text fields as in the JSON request. PATCH also accepts a request containing only the photo. Requests without a photo may still use JSON.

Approved browser origins are listed in `ALLOWED_ORIGINS` as comma-separated URLs. Auth routes share a limit of 10 requests per IP address per 15 minutes. HTTP and controller events are logged as JSON.

## Run the checks

Use a separate PostgreSQL database with the same locale. Replace the connection string with the one for your test database.

```sh
export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/announcements_test
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
npm run typecheck
npm test
```
