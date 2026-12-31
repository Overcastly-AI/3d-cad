---
title: "Run your own Loft server: backup, restore and upgrade"
description: Look after a self-hosted Loft CAD server. Back up and restore every part, open it to your team safely, upgrade it, and choose how many cores it needs.
---

# Your own server

Start with [Install](./install.md). This page is for the day after: when the parts
on your server matter to somebody.

## Back it up first

From the folder where you cloned Loft, with Loft running:

```bash
scripts/backup.sh
```

This writes a new folder, `backups/loft-` and the time. Nobody has to stop working.
It needs `python3` on the server.

Copy that folder to another machine. It holds every part and the password hashes, so
protect it like the server itself. To choose the place, give it:
`scripts/backup.sh /srv/loft/monday`.

What is in it:

<!--@include: ../docs/OPERATIONS.md#stateful-->

## Practice the restore

A backup you have never restored is a hope. On a spare machine, install Loft, copy
the backup there, and run:

```bash
docker compose up -d db
scripts/restore.sh backups/loft-20261231T120000Z
```

It refuses to write over a Loft that has data in it. `--force` allows it, and
**replaces everything there**.

<!--@include: ../docs/OPERATIONS.md#restore-steps-->

## Open it to your team

The settings that come with Loft are for one person on one computer. Before anyone
else can reach the server:

1. Put these in `.env`, with your own values. `openssl rand -hex 32` makes a good
   one.

   ```bash
   LOFT_ENV=production
   JWT_SECRET=
   POSTGRES_PASSWORD=
   S3_SECRET_ACCESS_KEY=
   ```

2. Put HTTPS in front of port 8080.
3. Run `docker compose up -d`.

If a secret is missing or still the public default, Loft refuses to start and names
it.

::: warning If you have already used this Loft
Postgres keeps the password it was first started with. Changing `POSTGRES_PASSWORD`
in `.env` does not change it in the database. Set these values before the first
start, or move your data to a new install with a backup and a restore.
:::

The details:

<!--@include: ../docs/OPERATIONS.md#security-->

## Upgrade

<!--@include: ../docs/OPERATIONS.md#upgrade-->

Read the
[upgrade notes](https://github.com/Overcastly-AI/3d-cad/blob/main/docs/OPERATIONS.md#upgrade-notes)
first. `just` is a [small program](https://just.systems/) that runs the project's
commands; `scripts/backup.sh` does the same without it.

## How big a server

<!--@include: ../docs/OPERATIONS.md#sizes-->

Everything else, from metrics to an outside object store, is in
[Operations](https://github.com/Overcastly-AI/3d-cad/blob/main/docs/OPERATIONS.md).
