export type ThemeId = 'mist' | 'paper' | 'celadon' | 'ink';

export type FontFamilyId = 'sans' | 'serif';

export interface UserPreferences {
  theme: ThemeId;
  fontFamily: FontFamilyId;
  fontSize: number;
  lineHeight: number;
}

export interface UserDto {
  id: string;
  username: string;
  email: string;
  preferences: UserPreferences;
  createdAt: string;
}

export interface NotebookDto {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  documentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotebookCounts {
  all: number;
  starred: number;
  trash: number;
  uncategorized: number;
}

export interface TagCount {
  tag: string;
  count: number;
}

export type DocumentStatus = 'draft' | 'revising' | 'done';

export interface DocumentSummaryDto {
  id: string;
  notebookId: string | null;
  title: string;
  excerpt: string;
  summary: string;
  chapterGoal: string;
  status: DocumentStatus;
  sortOrder: number;
  tags: string[];
  isStarred: boolean;
  isTrashed: boolean;
  trashedAt: string | null;
  wordCount: number;
  charCount: number;
  readingMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDto extends DocumentSummaryDto {
  contentHtml: string;
  contentText: string;
}

export interface SnapshotSummaryDto {
  id: string;
  documentId: string;
  title: string;
  label: string;
  wordCount: number;
  createdAt: string;
}

export interface SnapshotDto extends SnapshotSummaryDto {
  contentHtml: string;
  contentText: string;
}

export interface AiModelProfileDto {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  temperature: number;
  systemPrompt: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
}

export interface AiConfigDto {
  baseUrl: string;
  model: string;
  temperature: number;
  systemPrompt: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  usingServerDefault: boolean;
  serverDefaultAvailable: boolean;
  serverDefaultModel: string;
  activeProfileId: string;
  profiles: AiModelProfileDto[];
  updatedAt: string | null;
}

export type AiRewriteAction =
  | 'polish'
  | 'expand'
  | 'shorten'
  | 'tone'
  | 'fix'
  | 'translate'
  | 'custom';

export type AiTone = 'formal' | 'casual' | 'poetic' | 'academic';

export type AiContinueMode = 'continue' | 'paragraph' | 'outline';

export interface AiMessageDto {
  id: string;
  documentId: string;
  role: 'user' | 'assistant';
  content: string;
  actionType: string | null;
  createdAt: string;
}

export interface HeadingItem {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

export type LoreCategory =
  | 'character'
  | 'place'
  | 'rule'
  | 'org'
  | 'item'
  | 'term';

export interface LoreCardDto {
  id: string;
  notebookId: string | null;
  category: LoreCategory;
  name: string;
  aliases: string[];
  summary: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type LoreDiscussMode = 'brainstorm' | 'critique' | 'interview' | 'timeline';

export interface LoreDiscussionMessageDto {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: LoreDiscussMode | null;
  createdAt: string;
}

export interface BackupDocumentItem {
  notebookName: string | null;
  title: string;
  contentHtml: string;
  summary?: string;
  chapterGoal?: string;
  status?: DocumentStatus;
  tags: string[];
  isStarred: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BackupLoreItem {
  notebookName: string | null;
  category: LoreCategory;
  name: string;
  aliases: string[];
  summary: string;
  content: string;
}

export interface WorkspaceBackupPayload {
  format: 'qingjian-backup-v1';
  exportedAt: string;
  notebooks: Array<{ name: string; color: string; sortOrder: number }>;
  documents: BackupDocumentItem[];
  loreCards: BackupLoreItem[];
}

export type ThreadStatus = 'planted' | 'progress' | 'resolved';

export interface PlotThreadDto {
  id: string;
  notebookId: string | null;
  documentId: string | null;
  title: string;
  note: string;
  status: ThreadStatus;
  createdAt: string;
  updatedAt: string;
}

export interface QuickNoteDto {
  id: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StyleSampleDto {
  id: string;
  name: string;
  description: string;
  excerpt: string;
  createdAt: string;
  updatedAt: string;
}

export interface WritingStatsDto {
  dailyGoal: number;
  todayWords: number;
  streakDays: number;
  days: Array<{ date: string; words: number }>;
}

export interface ShareLinkDto {
  id: string;
  documentId: string;
  token: string;
  hasPassword: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'mist',
  fontFamily: 'sans',
  fontSize: 16,
  lineHeight: 1.85,
};
