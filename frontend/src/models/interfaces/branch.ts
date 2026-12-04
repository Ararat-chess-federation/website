import { IArticleText } from "./article";
import { IImage } from "./image";
import { ITrainer } from "./trainer";

export interface IBranch {
  id: number;
  url: string;
  address: string;
  mapUrl: string | null;
  latitude?: number | null;
  longitude?: number | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
  trainers: ITrainer[];
  mainImage: IImage;
  description: IArticleText[];
}
