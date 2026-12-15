// Types mirroring the Flask API payloads (backend/app/services/analytics.py)

export type Party = {
  code: string;
  name_fr: string;
  name_ar: string | null;
  color: string;
  color_dark: string;
  known: boolean;
  years: string;
  local_votes_total: number;
};

export type Meta = {
  generated_at: string;
  attribution: string;
  files: string[];
  years: number[];
  latest_year: number;
  regions: string[];
  parties: Party[];
  other_color: string;
  rules: Record<string, { local: string | null; assumption: string | null }>;
  simulator: { quotas: string[]; thresholds: number[] };
};

export type NationalSummary = {
  year: number;
  n_constituencies: number;
  n_parties: number;
  valid_votes: number;
  registered: number | null;
  voters: number | null;
  registered_estimated: boolean;
  turnout: number | null;
  null_rate: number | null;
  seats_local: number;
  seats_all: number;
  upper_lists: string | null;
  majority: number;
  enp_votes: number | null;
  enp_seats: number | null;
  enp_seats_all: number | null;
  gallagher: number | null;
  top_party_votes: string;
  top_party_seats: string;
  top_party_seats_n: number;
  avg_lists: number;
  competitive: number;
  flipped: number | null;
  pedersen: number | null;
};

export type PartyResult = {
  year: number;
  party: string;
  votes: number;
  vote_share: number | null;
  seats: number | null;
  seat_share: number | null;
  seats_all: number | null;
  seat_share_all: number | null;
  votes_upper?: number | null;
  upper_share?: number | null;
  lists?: number;
  wins?: number;
  rank?: number;
  delta_share_pp?: number | null;
  delta_seats?: number | null;
  delta_seats_all?: number | null;
};

export type Insight = { id: string; title: string; text: string; tone: "neutral" | "up" | "down" | "alert"; link?: string };

export type Overview = {
  year: number;
  previous_year: number | null;
  summary: NationalSummary;
  previous_summary: NationalSummary | null;
  parties: PartyResult[];
  insights: Insight[];
  rule: string | null;
};

export type Transition = { year: number; from_party: string; to_party: string; n: number };

export type Trends = {
  summary: NationalSummary[];
  parties: PartyResult[];
  volatility: { year_from: number; year_to: number; pedersen: number }[];
  transitions: Transition[];
};

export type RegionSummary = {
  year: number;
  region: string;
  n_constituencies: number;
  seats_total: number;
  registered: number | null;
  voters: number | null;
  valid_votes: number;
  turnout: number | null;
  leader: string;
  leader_share: number;
  enp: number | null;
  flipped: number | null;
  prev_leader: string | null;
  turnout_delta_pp: number | null;
};

export type RegionResult = { year: number; region: string; party: string; votes: number; seats: number; vote_share: number };

export type Constituency = {
  year: number;
  circ_id: string;
  circonscription: string;
  province: string;
  region: string;
  region_original: string;
  seats_total: number;
  turnout: number | null;
  registered: number | null;
  registered_estimated: boolean;
  voters: number | null;
  null_rate: number | null;
  valid_votes: number;
  winner: string;
  winner_share: number;
  winner_votes: number;
  runner_up: string | null;
  runner_up_share: number | null;
  runner_up_votes: number | null;
  enp: number | null;
  n_lists: number;
  seat_split: string | null;
  margin_pp: number;
  margin_votes: number;
  prev_year: number | null;
  prev_winner: string | null;
  flipped: boolean;
  turnout_delta_pp: number | null;
  pedersen: number | null;
};

export type ConstituencyDetail = {
  circ_id: string;
  name: string;
  region: string;
  province: string;
  by_year: Constituency[];
  results: { year: number; party: string; votes: number; vote_share: number; seats: number }[];
};

export type PlaceRow = { circ_id: string; circonscription: string; region: string; votes: number; vote_share: number; seats: number | null };

export type PartyProfile = {
  code: string;
  year: number;
  history: PartyResult[];
  strongholds: PlaceRow[];
  weakest: PlaceRow[];
  regions: RegionResult[];
  constituencies_contested: number;
  constituencies_won: number;
  gained: { circ_id: string; circonscription: string; region: string; prev_winner: string }[];
  lost: { circ_id: string; circonscription: string; region: string; winner: string }[];
  governments: { gov_id: number; name: string; start: string; end: string | null; head_party: string; ministers: number; women: number }[];
};

export type Government = {
  gov_id: number;
  name: string;
  start: string;
  end: string | null;
  election_year: number | null;
  n_ministers: number;
  n_women: number;
  head_party: string;
  n_parties: number;
  coalition_seats: number | null;
  coalition_seat_share: number | null;
  women_share: number;
  technocrats: number;
  head_party_rank: number | null;
};

export type GovernmentParty = {
  gov_id: number;
  party: string;
  ministers: number;
  women: number;
  seats_all: number | null;
  seat_share_all: number | null;
  minister_share: number;
};

export type Simulation = {
  year: number;
  rule: { quota: string; threshold: number };
  legal_rule: { quota: string | null; threshold: number; label: string | null };
  parties: { party: string; votes: number; seats: number; seats_sim: number; vote_share: number; seat_share: number; seat_share_sim: number; delta: number }[];
  constituencies_changed: number;
  n_constituencies: number;
  indices: {
    enp_seats: number; enp_seats_sim: number; gallagher: number; gallagher_sim: number;
    parties_with_seats: number; parties_with_seats_sim: number;
  };
};

export type Check = {
  check: string;
  description: string;
  status: "pass" | "warn" | "fail" | "info";
  violations: number;
  examples: Record<string, unknown>[];
};

export type Quality = {
  manifest: { generated_at: string; raw_dir: string; files: string[]; tables: Record<string, number>; years: number[] };
  report: {
    years: number[];
    rows: { results: number; constituencies: number };
    transform: {
      files: { file: string; year: number; sheet: string; rows: number; list_types: Record<string, number>;
               mapped_columns: Record<string, string>; party_columns: string[]; ignored_columns: string[]; notes: string[] }[];
      dropped: Record<string, number>;
      merged_codes: Record<string, string>;
      regions_harmonised: number;
      estimated_registered: Record<string, boolean>;
      ignored_files: { file: string; reason: string }[];
    };
    seats: { year: number; list_type: string; status: string; seats?: number; rule?: { quota: string; threshold: number; seats?: number } }[];
    checks: Check[];
  };
};

/* ------------------------------------------------------------------ descriptive statistics (/api/stats) */
export type Summary = {
  label: string; scale: number; n: number; mean: number; sd: number; min: number; q1: number; median: number;
  q3: number; max: number; iqr: number; cv: number | null; skew: number | null; kurtosis: number | null;
};
export type Bin = { from: number; to: number; count: number };
export type Box = { n: number; min: number; q1: number; median: number; q3: number; max: number; mean: number; outliers: number[] };
export type Stats = {
  year: number;
  n: number;
  descriptive: Record<"turnout" | "winner_share" | "margin_pp" | "enp" | "n_lists", Summary>;
  histograms: Record<"turnout" | "margin_pp" | "winner_share", Bin[]>;
  party_box: (Box & { party: string })[];
  region_box: (Box & { region: string })[];
  contingency: { rows: string[]; cols: string[]; observed: number[][] };
};
