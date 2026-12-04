# Backups

Two scripts in this folder:

- `backup.sh`: makes a full backup and uploads it to Google Drive
- `restore.sh`: downloads a backup and restores it

Both read their settings from `backup.env` in the same folder.

## What a backup contains

One `.tar.gz` file with:

- `database.sql.gz`: dump of the whole MariaDB `strapi` database (all content, admin users, roles, API tokens, article authors)
- `strapi-uploads/`: all uploaded images

## Monthly and manual backups

| | Command | File name | Kept |
|---|---|---|---|
| Monthly | `./backup.sh --monthly` (run by cron) | `ararat-backup-monthly-YYYY-MM-DD_HHMM.tar.gz` | last `KEEP` (6) |
| Manual | `./backup.sh` (run by hand) | `ararat-backup-manual-YYYY-MM-DD_HHMM.tar.gz` | last `KEEP_MANUAL` (3) |

Each type only deletes its own old files, so manual backups never push out monthly ones.

Run a manual backup before risky changes: a deploy with schema changes, a Strapi or MariaDB upgrade, or deleting a lot of content:

```sh
cd /path/to/website/scripts
./backup.sh
```

## What backup.sh does

1. Dumps the database from the MariaDB container. The site keeps running. The root password is read inside the container, so it is not stored in the script.
2. Checks that the dump is complete.
3. Packs the dump and `strapi-uploads/` into one archive.
4. Uploads it to Google Drive with rclone.
5. Deletes old backups of the same type (monthly or manual) beyond the limit. Other files in the Drive folder are never touched.
6. Optionally sends a Telegram message: ✅ with the size, or ❌ with the failed line.

If another backup is still running, a new one exits without doing anything.

## Settings (backup.env)

| Setting | Default | Meaning |
|---|---|---|
| `WEBSITE_DIR` | parent folder of the script | Folder with `docker-compose.yml` and `strapi-uploads` |
| `DB_CONTAINER` | `araratchessnews-mariadb` | MariaDB container name |
| `STRAPI_CONTAINER` | `araratchessnews-strapi` | Strapi container (stopped during a restore) |
| `DB_NAME` | `strapi` | Database name |
| `UPLOADS_DIR` | `strapi-uploads` | Uploads folder inside `WEBSITE_DIR` |
| `RCLONE_REMOTE` | `gdrive:ararat-backups` | rclone remote and Drive folder |
| `KEEP` | `6` | How many monthly backups to keep on Drive |
| `KEEP_MANUAL` | `3` | How many manual backups to keep on Drive |
| `TELEGRAM_BOT_TOKEN` | empty | Bot token for notifications (optional) |
| `TELEGRAM_CHAT_ID` | empty | Your private chat id with the bot (optional) |

## Setup (once, on the server)

### 1. Install rclone

```sh
curl https://rclone.org/install.sh | sudo bash
```

### 2. Connect Google Drive

```sh
rclone config
```

Answer the prompts:

- `n` (new remote), name: `gdrive`
- Storage: `drive` (Google Drive)
- `client_id` and `client_secret`: leave empty
- Scope: `1` (full access)
- `service_account_file`: leave empty
- Edit advanced config: `n`
- Use web browser to automatically authenticate: `n` (the server has no browser)
- rclone prints a command like `rclone authorize "drive" "..."`. Run it on your own computer (download rclone from https://rclone.org/downloads/), log in to Google in the browser that opens, then paste the token it prints back into the server prompt.
- Configure as a Shared Drive: `n`
- `y` to save, `q` to quit

Check that it works:

```sh
rclone mkdir gdrive:ararat-backups
rclone lsd gdrive:
```

### 3. Copy the scripts

Put `backup.sh`, `restore.sh` and `backup.env.example` into a `scripts` folder inside the website folder on the server (next to `docker-compose.yml` and `strapi-uploads`):

```sh
cd /path/to/website/scripts
cp backup.env.example backup.env
chmod +x backup.sh restore.sh
```

If the scripts live somewhere else, set `WEBSITE_DIR` in `backup.env`.

### 4. Telegram notifications (optional)

1. Send any message to your bot in Telegram (a private chat, not the channel).
2. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy `message.chat.id`.
3. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `backup.env`.

### 5. Test

```sh
./backup.sh
rclone lsf gdrive:ararat-backups
```

The new backup should be listed, and you should get the Telegram message if it is configured.

### 6. Schedule monthly

```sh
crontab -e
```

Add (runs at 03:00 on the 1st of every month):

```
0 3 1 * * /path/to/website/scripts/backup.sh --monthly >> /path/to/website/scripts/backup.log 2>&1
```

## Restore

```sh
./restore.sh                                        # list backups on Google Drive
./restore.sh latest                                 # restore the newest backup
./restore.sh ararat-backup-monthly-2026-12-01_0300.tar.gz   # restore a specific backup
./restore.sh /path/to/ararat-backup-...tar.gz       # restore a local file
```

It asks you to type `yes` before changing anything (add `--yes` to skip the question). Then it:

1. Downloads and unpacks the backup, and checks that it is complete.
2. Saves the current database to `before-restore-<date>.sql.gz` in the website folder.
3. Stops the Strapi container.
4. Replaces the database with the one from the backup.
5. Moves the current `strapi-uploads` to `strapi-uploads.before-restore-<date>` and puts the backup's images in its place.
6. Starts Strapi again.

After checking the site and `/strapi/admin`, delete the `before-restore-*` copies.

If something goes wrong, the script prints where the previous data is. To go back to it:

```sh
docker stop araratchessnews-strapi
gunzip -c before-restore-<date>.sql.gz | docker exec -i araratchessnews-mariadb sh -c 'exec mariadb -uroot -p"$MYSQL_ROOT_PASSWORD"'
rm -rf strapi-uploads && mv strapi-uploads.before-restore-<date> strapi-uploads
docker start araratchessnews-strapi
```

## Logs and troubleshooting

- Cron runs write to `scripts/backup.log`: `tail -n 50 backup.log`
- `rclone: command not found` in the log: cron has a short `PATH`. Use the full path from `which rclone`, or add `PATH=/usr/local/bin:/usr/bin:/bin` as the first line of the crontab.
- `Error response from daemon: No such container`: check the names with `docker ps` and set `DB_CONTAINER` / `STRAPI_CONTAINER` in `backup.env`.
- Google token expired or revoked: run `rclone config reconnect gdrive:` and repeat the browser login.
- The backup needs free disk space in `/tmp` of about the size of `strapi-uploads` plus the database.
