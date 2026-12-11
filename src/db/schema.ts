import { pgTable, serial, text, integer, timestamp, index } from 'drizzle-orm/pg-core';

export const sqlUsers = pgTable('sql_users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiChatSessions = pgTable(
  'ai_chat_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => sqlUsers.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    title: text('title').notNull(),
    model: text('model').notNull(),
    systemRole: text('system_role').notNull(),
    systemInstruction: text('system_instruction').notNull().default(''),
    groundingMode: text('grounding_mode').notNull().default('none'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('ai_chat_sessions_user_ws_idx').on(table.userId, table.workspaceId)]
);

export const aiChatMessages = pgTable(
  'ai_chat_messages',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => aiChatSessions.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    model: text('model'),
    sourcesJson: text('sources_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_chat_messages_session_idx').on(table.sessionId)]
);

export const deepResearchJobs = pgTable(
  'deep_research_jobs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => sqlUsers.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    prompt: text('prompt').notNull(),
    interactionId: text('interaction_id').notNull().unique(),
    status: text('status').notNull(),
    stepsJson: text('steps_json'),
    reportMarkdown: text('report_markdown'),
    citationsJson: text('citations_json'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('deep_research_jobs_user_ws_idx').on(table.userId, table.workspaceId)]
);

export const documentAnalyses = pgTable(
  'document_analyses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => sqlUsers.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    mode: text('mode').notNull(),
    prompt: text('prompt').notNull(),
    reply: text('reply').notNull(),
    structuredJson: text('structured_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('document_analyses_user_ws_idx').on(table.userId, table.workspaceId)]
);

export type SqlUser = typeof sqlUsers.$inferSelect;
export type AiChatSessionRow = typeof aiChatSessions.$inferSelect;
export type AiChatMessageRow = typeof aiChatMessages.$inferSelect;
export type DeepResearchJobRow = typeof deepResearchJobs.$inferSelect;
export type DocumentAnalysisRow = typeof documentAnalyses.$inferSelect;
