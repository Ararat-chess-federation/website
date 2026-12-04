const FILE_UID = "plugin::upload.file";
const TEXT_TYPES = ["string", "text", "richtext", "blocks", "json"];
const UPLOAD_PATH = /\/uploads\/([^\s"'()<>?#\]\\]+)/g;
const MAX_DELETE_SHARE = 0.5;

interface IFile {
  id: number;
  name: string;
  url: string;
  size?: number;
  createdAt: string;
  formats?: Record<string, { url: string }> | null;
}

const getBaseName = (url: string) => url.split("/").pop() ?? url;

async function getRelatedFileIds() {
  const { joinTable } = strapi.db.metadata.get(FILE_UID).attributes.related as unknown as {
    joinTable: { name: string; joinColumn: { name: string }; morphColumn: { idColumn: { name: string }; typeColumn: { name: string } } };
  };
  const fileColumn = joinTable.joinColumn.name;
  const idColumn = joinTable.morphColumn.idColumn.name;
  const typeColumn = joinTable.morphColumn.typeColumn.name;

  const rows: Record<string, number | string>[] = await strapi.db
    .connection(joinTable.name)
    .select(fileColumn, idColumn, typeColumn);

  const idsByType = new Map<string, Set<number>>();

  for (const row of rows) {
    const type = String(row[typeColumn]);
    const ids = idsByType.get(type) ?? new Set<number>();
    ids.add(Number(row[idColumn]));
    idsByType.set(type, ids);
  }

  const existingByType = new Map<string, Set<number>>();

  for (const [type, ids] of idsByType) {
    if (!strapi.db.metadata.has(type)) {
      existingByType.set(type, new Set());
      continue;
    }

    const found = await strapi.db.query(type as never).findMany({
      select: ["id"],
      where: { id: { $in: [...ids] } },
    });
    existingByType.set(type, new Set(found.map(({ id }) => Number(id))));
  }

  const used = new Set<number>();

  for (const row of rows) {
    if (existingByType.get(String(row[typeColumn]))?.has(Number(row[idColumn]))) {
      used.add(Number(row[fileColumn]));
    }
  }

  return used;
}

async function getFileNamesInText() {
  const names = new Set<string>();
  const models = [
    ...Object.entries(strapi.contentTypes).filter(([uid]) => uid.startsWith("api::")),
    ...Object.entries(strapi.components),
  ];

  for (const [uid, model] of models) {
    const fields = Object.entries(model.attributes as Record<string, { type: string }>)
      .filter(([, attribute]) => TEXT_TYPES.includes(attribute.type))
      .map(([name]) => name);

    if (!fields.length) {
      continue;
    }

    const rows = await strapi.db.query(uid as never).findMany({ select: fields });

    for (const row of rows) {
      for (const field of fields) {
        const value = row[field];
        const text = typeof value === "string" ? value : JSON.stringify(value ?? "");

        for (const match of text.matchAll(UPLOAD_PATH)) {
          names.add(match[1]);
        }
      }
    }
  }

  return names;
}

function isUsedInText(file: IFile, names: Set<string>) {
  const urls = [file.url, ...Object.values(file.formats ?? {}).map(({ url }) => url)];

  return urls.some((url) => names.has(getBaseName(url)));
}

export async function cleanUnusedMedia() {
  const dryRun = process.env.MEDIA_CLEANUP_DRY_RUN !== "false";
  const minAgeDays = Number(process.env.MEDIA_CLEANUP_MIN_AGE_DAYS || 30);
  const cutoff = new Date(Date.now() - minAgeDays * 24 * 60 * 60 * 1000);

  const files: IFile[] = await strapi.db.query(FILE_UID).findMany();
  const [relatedIds, namesInText] = await Promise.all([getRelatedFileIds(), getFileNamesInText()]);

  const unused = files.filter(
    (file) =>
      new Date(file.createdAt) < cutoff &&
      !relatedIds.has(file.id) &&
      !isUsedInText(file, namesInText)
  );

  const sizeMb = (unused.reduce((sum, file) => sum + (file.size ?? 0), 0) / 1024).toFixed(1);

  console.log(
    `Media cleanup: ${unused.length} of ${files.length} files unused (older than ${minAgeDays} days, ${sizeMb} MB)${dryRun ? " [dry run]" : ""}`
  );

  const tooMany = unused.length > files.length * MAX_DELETE_SHARE;
  const deleteNow = !dryRun && !tooMany;

  for (const file of unused) {
    console.log(`  ${deleteNow ? "deleting" : "would delete"}: #${file.id} ${file.name} (${file.url})`);
  }

  if (!dryRun && tooMany) {
    console.error(
      `Media cleanup aborted: ${unused.length} of ${files.length} files would be deleted (more than ${MAX_DELETE_SHARE * 100}%). Nothing was deleted, check the list above.`
    );
  }

  if (!deleteNow || !unused.length) {
    return { total: files.length, unused: unused.length, deleted: 0 };
  }

  const uploadService = strapi.plugin("upload").service("upload");
  let deleted = 0;

  for (const file of unused) {
    try {
      await uploadService.remove(file);
      deleted++;
    } catch (error) {
      console.error(`Media cleanup: failed to delete #${file.id} ${file.name}`, error);
    }
  }

  console.log(`Media cleanup: deleted ${deleted} files`);

  return { total: files.length, unused: unused.length, deleted };
}
