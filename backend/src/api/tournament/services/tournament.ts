import { factories } from "@strapi/strapi";

const BASE_URL = "https://lichess.org/api/broadcast";
const CHESS_RESULTS_HOST = "chess-results.com";
const ARMENIA_FEDERATION = "ARM";

interface ILichessBroadcast {
  tour: {
    name: string;
    url: string;
    image?: string;
    info?: { standings?: string };
  };
  rounds: {
    name: string;
    url: string;
    finished?: boolean;
    ongoing?: boolean;
    startsAt?: number;
  }[];
}

export default factories.createCoreService(
  "api::tournament.tournament",
  () => ({
    async getTournamentsData(idsStr?: string | null) {
      if (!idsStr) {
        return [];
      }

      const ids = idsStr
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);

      return Promise.all(ids.map(getTournamentById));
    },
  })
);

function getStandingsUrl(standings: string | undefined, fallback: string) {
  if (!standings) {
    return fallback;
  }

  try {
    const url = new URL(standings);

    if (url.hostname.endsWith(CHESS_RESULTS_HOST)) {
      url.searchParams.set("fedb", ARMENIA_FEDERATION);
    }

    return url.toString();
  } catch {
    return fallback;
  }
}

async function getTournamentById(id: string) {
  try {
    const res = await fetch(`${BASE_URL}/${encodeURIComponent(id)}`);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const { tour, rounds } = (await res.json()) as ILichessBroadcast;
    const currentRound = rounds?.find((round) => !round.finished);

    if (!currentRound) {
      return null;
    }

    const startsAt = currentRound.startsAt ?? null;
    const ongoing = currentRound.ongoing === true || (startsAt !== null && startsAt <= Date.now());

    return {
      name: tour.name,
      round: currentRound.name,
      ongoing,
      startsAt,
      url: currentRound.url,
      image: tour.image ?? null,
      standings: getStandingsUrl(tour.info?.standings, tour.url),
    };
  } catch (e) {
    console.log(`Error fetching data from lichess with id: ${id}`, e.message);
    return null;
  }
}
