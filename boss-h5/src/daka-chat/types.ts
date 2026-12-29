export interface Project {
  id: string;
  name: string;
  createdAt: number;
}

export interface Answer {
  title: string;
  body: string;
  facts?: { label: string; value: string }[];
}

export type VehicleQuery = { kind: 'location'; plate: string } | {
  kind: 'track'; plate: string; color: '黄色' | '蓝色' | '黄绿色'; start: number; end: number;
};

export type VehicleLookup = (query: VehicleQuery) => Promise<Answer>;

export interface Turn {
  id: string;
  question: string;
  at: number;
  answer: Answer;
}

export interface Conversation {
  id: string;
  projectId: string | null;
  turns: Turn[];
}

export interface Entry {
  projects: Project[];
  current: Conversation;
}

export type PromptKind = 'location' | 'track' | 'waybill';

export interface Prompt {
  kind: PromptKind;
  title: string;
  subtitle: string;
  label: string;
  text: string;
}

export interface Submission {
  scope: Conversation;
  id: string;
  question: string;
  submissionId?: string;
}

export type SendStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'rejected';

export interface ChatService {
  open(): Promise<Entry>;
  select(projectId: string): Promise<Conversation>;
  ask(conversation: Conversation, id: string, text: string): Promise<Turn>;
}

export const MAX_QUESTION_LENGTH = 2000;
