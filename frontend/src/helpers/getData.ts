import qs from "qs";
import {
  IDataParams,
  IUrlTypes,
  TypeMapping,
} from "../models/interfaces/getData";
import { IMeta } from "../models/interfaces/meta";

export default async function getData<T extends IUrlTypes>({
  type,
  params = {},
  filters = {},
  populate = {},
  fields = [],
  sort = "",
  offset = 0,
  limit = 10,
  locale = "hy",
  revalidate = 3600,
}: IDataParams<T>): Promise<{ data: TypeMapping[T]; meta: IMeta }> {
  const query = qs.stringify(
    {
      populate,
      fields,
      filters,
      sort,
      locale,
      pagination: { start: offset, limit },
      ...params,
    },
    {
      encodeValuesOnly: true,
    }
  );

  const url = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/${type}?${query}`;

  try {
    const res = await fetch(url, {
      next: { revalidate },
    });

    if (!res.ok) {
      throw new Error(`${res.statusText} to "${type.toUpperCase()}" with query:${query}`);
    }

    return res.json();
  } catch (e) {
    console.error(e);

    return { data: [] } as any;
  }
}
