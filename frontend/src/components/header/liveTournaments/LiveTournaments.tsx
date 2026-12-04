import getData from "../../../helpers/getData";
import { use } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import "./LiveTournaments.css";
import { ITournamentData } from "../../../models/interfaces/tournament";

const REVALIDATE_SECONDS = 300;
const TIME_ZONE = "Asia/Yerevan";

export default function LiveTournaments() {
  const { data }: { data: ITournamentData[] } = use(
    getData({ type: "tournament", revalidate: REVALIDATE_SECONDS })
  );

  const tournaments = data?.filter(Boolean) ?? [];

  if (!tournaments.length) {
    return null;
  }

  const isLive = tournaments.some(({ ongoing }) => ongoing);

  return (
    <>
      <li className="live">
        <span className={`live_dot ${isLive ? "live_dot--on" : ""}`} aria-hidden="true" />
        LIVE
        <div className="tournaments">
          {tournaments.map((el) => (
            <Tournament key={el.url} tournament={el} />
          ))}
        </div>
      </li>
    </>
  );
}

function Tournament({ tournament }: { tournament: ITournamentData }) {
  const t = useTranslations("liveTournaments");
  const locale = useLocale();

  const { name, image, standings, url, round, ongoing, startsAt } = tournament;
  const startTime = startsAt
    ? new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: TIME_ZONE,
      }).format(new Date(startsAt))
    : null;

  return (
    <div className="live_tournament">
      <div className="live_container">
        {image && <Image src={image} alt={name ?? ""} width={100} height={50} unoptimized />}
        <div className="live_links">
          <ExternalLink title={t("games")} url={url} />
          <ExternalLink title={t("standings")} url={standings} />
        </div>
      </div>
      <p className="live_status">
        <span className={`live_dot ${ongoing ? "live_dot--on" : ""}`} aria-hidden="true" />
        {ongoing
          ? t("liveNow", { round })
          : startTime
            ? t("next", { round, time: startTime })
            : t("nextNoTime", { round })}
      </p>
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
