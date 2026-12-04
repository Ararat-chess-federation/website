import fs from "fs/promises";
import path from "path";
import type { Core } from "@strapi/strapi";

const UID = "api::article.article";
const LOCALES = [
  { code: "hy", flag: "🇦🇲" },
  { code: "ru", flag: "🇷🇺" },
  { code: "en", flag: "🇬🇧" },
];
const MAX_AGE_DAYS = 7;
const TITLE_LIMIT = 200;
const inProgress = new Set<string>();

interface IMedia {
  url: string;
  mime?: string;
  name?: string;
  formats?: Record<string, { url: string }>;
}

interface IArticle {
  documentId: string;
  title: string;
  url: string;
  publishDate?: string;
  createdAt?: string;
  mainImage?: IMedia | null;
}

const getSiteUrl = () => (process.env.SERVER_URL || "https://ararat.chessnews.am").replace(/\/$/, "");

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const getStore = (strapi: Core.Strapi) => strapi.store({ type: "api", name: "telegram" });

async function getStrapiLocales(strapi: Core.Strapi): Promise<string[]> {
  const locales = (await strapi.plugin("i18n").service("locales").find()) as { code: string }[];

  return locales.map(({ code }) => code);
}

function isRecent(article: IArticle) {
  const date = new Date(article.publishDate || article.createdAt || 0);
  const age = Date.now() - date.getTime();

  return age <= MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function buildCaption(articles: { flag: string; locale: string; article: IArticle }[]) {
  const site = getSiteUrl();

  return articles
    .map(({ flag, locale, article }) => {
      const href = `${site}/${locale}/articles/${encodeURIComponent(article.url)}`;
      const title = escapeHtml(truncate(article.title, TITLE_LIMIT));

      return `${flag} <a href="${escapeHtml(href)}">${title}</a>`;
    })
    .join("\n\n");
}

async function getPhoto(strapi: Core.Strapi, media?: IMedia | null) {
  if (!media) {
    return null;
  }

  const url = media.formats?.large?.url || media.url;

  if (/^https?:\/\//.test(url)) {
    return url;
  }

  try {
    const file = await fs.readFile(path.join(strapi.dirs.static.public, url));

    return new Blob([file], { type: media.mime || "image/jpeg" });
  } catch {
    return `${getSiteUrl()}/strapi${url}`;
  }
}

async function sendToTelegram(caption: string, photo: Blob | string | null) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHANNEL_ID;
  const api = `https://api.telegram.org/bot${token}`;

  let res: Response;

  if (photo) {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", caption);
    form.append("parse_mode", "HTML");
    if (typeof photo === "string") {
      form.append("photo", photo);
    } else {
      form.append("photo", photo, "photo.jpg");
    }
    res = await fetch(`${api}/sendPhoto`, { method: "POST", body: form });
  } else {
    res = await fetch(`${api}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: caption, parse_mode: "HTML" }),
    });
  }

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: { message_id: number };
  };

  if (!res.ok || !data.ok) {
    throw new Error(`Telegram API error: ${data.description ?? res.status}`);
  }

  return data.result?.message_id;
}

export async function postArticleToTelegram(strapi: Core.Strapi, documentId: string) {
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHANNEL_ID || inProgress.has(documentId)) {
    return;
  }

  inProgress.add(documentId);

  try {
    const store = getStore(strapi);
    const key = `posted:${documentId}`;

    if (await store.get({ key })) {
      return;
    }

    const articles = [];
    const strapiLocales = await getStrapiLocales(strapi);

    for (const { code, flag } of LOCALES) {
      const strapiLocale = strapiLocales.find((locale) => locale === code || locale.startsWith(`${code}-`));

      if (!strapiLocale) {
        return;
      }

      const article = (await strapi.documents(UID).findOne({
        documentId,
        locale: strapiLocale,
        status: "published",
        populate: { mainImage: true },
      })) as unknown as IArticle | null;

      if (!article) {
        return;
      }

      articles.push({ flag, locale: code, article });
    }

    if (!isRecent(articles[0].article)) {
      return;
    }

    const photo = await getPhoto(strapi, articles[0].article.mainImage);
    const messageId = await sendToTelegram(buildCaption(articles), photo);

    await store.set({ key, value: { messageId, postedAt: new Date().toISOString() } });
    console.log("Posted article to Telegram", { documentId, messageId });
  } finally {
    inProgress.delete(documentId);
  }
}

export function registerTelegramPublishHook(strapi: Core.Strapi) {
  strapi.documents.use(async (ctx, next) => {
    const result = await next();

    if (ctx.uid === UID && ctx.action === "publish") {
      const documentId = (ctx.params as { documentId?: string })?.documentId;

      if (documentId) {
        postArticleToTelegram(strapi, documentId).catch((error) => {
          console.error("Failed to post article to Telegram:", documentId, error);
        });
      }
    }

    return result;
  });
}
