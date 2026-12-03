export interface ITournamentData {
  name: string;
  round: string;
  ongoing: boolean;
  startsAt: number | null;
  image: string | null;
  url: string;
  standings: string;
}
