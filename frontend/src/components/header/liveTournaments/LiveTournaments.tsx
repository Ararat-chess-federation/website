import getData from "../../../helpers/getData";
import { use } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import "./LiveTournaments.css";
import { ITournamentData } from "../../../models/interfaces/tournament";

export default function LiveTournaments() {
  const { data }: { data: ITournamentData[] } = use(
    getData({ type: "tournament" })
  );

  if (!data || !data.length) {
    return null;
  }

  return (
    <>
      <li className="live">
        LIVE
        <div className="tournaments">
          {data.map((el) => (
            <Tournament key={el.url} tournament={el} />
          ))}
        </div>
      </li>
    </>
  );
}

function Tournament({ tournament }: { tournament: ITournamentData }) {
  const t = useTranslations("liveTournaments");

  if (!tournament) {
    return null;
  }

  const { name, image, standings, url } = tournament;
  return (
    <div key={url} className="live_container">
      {image && <Image src={image} alt={name ?? ""} width={100} height={50} />}
      <div>
        <ExternalLink title={t("games")} url={url} />
        <ExternalLink title={t("standings")} url={standings} />
      </div>
    </div>
  );
}

function ExternalLink({ title, url }: { title: string; url: string }) {
  return (
    <div>
      <a href={url} target="_blank" rel="noopener noreferrer">
        {title}
      </a>
    </div>
  );
}
