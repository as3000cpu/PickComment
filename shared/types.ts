export type Platform = 'youtube' | 'instagram' | 'tiktok' | 'facebook';
export type ContentKind = 'video' | 'short' | 'post' | 'reel';

export interface ContentRef { platform: Platform; kind: ContentKind; id: string; url: string }

/** One comment exactly as supplied by the platform or the imported file. Missing values stay empty. */
export interface Entry {
  id: string;
  personKey: string;
  name: string;
  profileUrl: string;
  avatarUrl: string;
  text: string;
  publishedAt: string;
  isReply: boolean;
  isOwner: boolean;
  replyCount: number;
}

export interface Rules {
  onePerPerson: boolean;
  removeRepeats: boolean;
  includeReplies: boolean;
  excludeOwner: boolean;
  keywords: string[];
  excludedUsers: string[];
  excludedWords: string[];
  minMentions: number;
  after: string;
  before: string;
}

export type CollectionStatus = 'collecting' | 'complete' | 'partial' | 'unverified';

export interface Cursor { pageToken: string; pagesDone: boolean; replyQueue: string[]; replyToken: string }

export interface Giveaway {
  id: string;
  title: string;
  platform: Platform;
  source: 'youtube-api' | 'import';
  url: string;
  channelTitle: string;
  createdAt: string;
  fetchedAt: string;
  status: CollectionStatus;
  note: string;
  reportedCount: number | null;
  withReplies: boolean;
  cursor: Cursor | null;
  entryCount: number;
  peopleCount: number;
  rules: Rules;
  excludedIds: string[];
  expired: boolean;
}

export interface DrawSettings { winners: number; backups: number; onePrizePerPerson: boolean }

export interface Pick { rank: number; role: 'winner' | 'backup' | 'removed'; entry: Entry }

export interface DrawRecord {
  id: string;
  giveawayId: string;
  number: number;
  createdAt: string;
  rules: Rules;
  excludedIds: string[];
  settings: DrawSettings;
  poolSize: number;
  peopleCount: number;
  poolHash: string;
  collectionStatus: CollectionStatus;
  picks: Pick[];
}
