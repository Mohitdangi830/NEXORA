import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  sqlUsers,
  aiChatSessions,
  aiChatMessages,
  deepResearchJobs,
  documentAnalyses,
  type SqlUser,
  type AiChatSessionRow,
  type AiChatMessageRow,
  type DeepResearchJobRow,
  type DocumentAnalysisRow,
} from './schema.ts';

export async function getOrCreateSqlUser(input: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<SqlUser> {
  try {
    const [row] = await db
      .insert(sqlUsers)
      .values({
        uid: input.uid,
        email: input.email,
        displayName: input.displayName || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: sqlUsers.uid,
        set: {
          email: input.email,
          displayName: input.displayName || null,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('SQL error in getOrCreateSqlUser:', error);
    throw new Error('Unable to synchronize user record', { cause: error });
  }
}

export async function listChatSessions(
  userId: number,
  workspaceId: string
): Promise<AiChatSessionRow[]> {
  try {
    return await db
      .select()
      .from(aiChatSessions)
      .where(and(eq(aiChatSessions.userId, userId), eq(aiChatSessions.workspaceId, workspaceId)))
      .orderBy(desc(aiChatSessions.updatedAt))
      .limit(30);
  } catch (error) {
    console.error('SQL error in listChatSessions:', error);
    throw new Error('Unable to retrieve chat sessions', { cause: error });
  }
}

export async function getChatSessionWithMessages(
  userId: number,
  sessionId: number
): Promise<{ session: AiChatSessionRow; messages: AiChatMessageRow[] } | null> {
  try {
    const [session] = await db
      .select()
      .from(aiChatSessions)
      .where(and(eq(aiChatSessions.id, sessionId), eq(aiChatSessions.userId, userId)))
      .limit(1);

    if (!session) return null;

    const messages = await db
      .select()
      .from(aiChatMessages)
      .where(eq(aiChatMessages.sessionId, session.id))
      .orderBy(asc(aiChatMessages.createdAt), asc(aiChatMessages.id));

    return { session, messages };
  } catch (error) {
    console.error('SQL error in getChatSessionWithMessages:', error);
    throw new Error('Unable to retrieve chat session messages', { cause: error });
  }
}

export async function createChatSession(input: {
  userId: number;
  workspaceId: string;
  title: string;
  model: string;
  systemRole: string;
  systemInstruction: string;
  groundingMode: string;
}): Promise<AiChatSessionRow> {
  try {
    const [created] = await db
      .insert(aiChatSessions)
      .values({
        userId: input.userId,
        workspaceId: input.workspaceId,
        title: input.title.slice(0, 140),
        model: input.model,
        systemRole: input.systemRole,
        systemInstruction: input.systemInstruction.slice(0, 2000),
        groundingMode: input.groundingMode,
        updatedAt: new Date(),
      })
      .returning();
    return created;
  } catch (error) {
    console.error('SQL error in createChatSession:', error);
    throw new Error('Unable to create chat session', { cause: error });
  }
}

export async function updateChatSessionMeta(
  userId: number,
  sessionId: number,
  patch: {
    model: string;
    systemRole: string;
    systemInstruction: string;
    groundingMode: string;
  }
): Promise<void> {
  try {
    await db
      .update(aiChatSessions)
      .set({
        model: patch.model,
        systemRole: patch.systemRole,
        systemInstruction: patch.systemInstruction.slice(0, 2000),
        groundingMode: patch.groundingMode,
        updatedAt: new Date(),
      })
      .where(and(eq(aiChatSessions.id, sessionId), eq(aiChatSessions.userId, userId)));
  } catch (error) {
    console.error('SQL error in updateChatSessionMeta:', error);
    throw new Error('Unable to update chat session', { cause: error });
  }
}

export async function appendChatMessages(
  sessionId: number,
  entries: Array<{ role: string; content: string; model?: string; sourcesJson?: string | null }>
): Promise<AiChatMessageRow[]> {
  try {
    return await db
      .insert(aiChatMessages)
      .values(
        entries.map((e) => ({
          sessionId,
          role: e.role,
          content: e.content,
          model: e.model || null,
          sourcesJson: e.sourcesJson || null,
        }))
      )
      .returning();
  } catch (error) {
    console.error('SQL error in appendChatMessages:', error);
    throw new Error('Unable to save chat messages', { cause: error });
  }
}

export async function deleteChatSession(userId: number, sessionId: number): Promise<boolean> {
  try {
    const deleted = await db
      .delete(aiChatSessions)
      .where(and(eq(aiChatSessions.id, sessionId), eq(aiChatSessions.userId, userId)))
      .returning({ id: aiChatSessions.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('SQL error in deleteChatSession:', error);
    throw new Error('Unable to delete chat session', { cause: error });
  }
}

export async function createDeepResearchJob(input: {
  userId: number;
  workspaceId: string;
  prompt: string;
  interactionId: string;
  status: string;
}): Promise<DeepResearchJobRow> {
  try {
    const [row] = await db
      .insert(deepResearchJobs)
      .values({
        userId: input.userId,
        workspaceId: input.workspaceId,
        prompt: input.prompt,
        interactionId: input.interactionId,
        status: input.status,
        updatedAt: new Date(),
      })
      .returning();
    return row;
  } catch (error) {
    console.error('SQL error in createDeepResearchJob:', error);
    throw new Error('Unable to save deep research job', { cause: error });
  }
}

export async function listDeepResearchJobs(
  userId: number,
  workspaceId: string
): Promise<DeepResearchJobRow[]> {
  try {
    return await db
      .select()
      .from(deepResearchJobs)
      .where(and(eq(deepResearchJobs.userId, userId), eq(deepResearchJobs.workspaceId, workspaceId)))
      .orderBy(desc(deepResearchJobs.updatedAt))
      .limit(20);
  } catch (error) {
    console.error('SQL error in listDeepResearchJobs:', error);
    throw new Error('Unable to retrieve deep research jobs', { cause: error });
  }
}

export async function getDeepResearchJobByInteractionId(
  userId: number,
  interactionId: string
): Promise<DeepResearchJobRow | null> {
  try {
    const [row] = await db
      .select()
      .from(deepResearchJobs)
      .where(
        and(eq(deepResearchJobs.userId, userId), eq(deepResearchJobs.interactionId, interactionId))
      )
      .limit(1);
    return row ?? null;
  } catch (error) {
    console.error('SQL error in getDeepResearchJobByInteractionId:', error);
    throw new Error('Unable to retrieve deep research job', { cause: error });
  }
}

export async function updateDeepResearchJob(
  userId: number,
  interactionId: string,
  patch: {
    status: string;
    stepsJson?: string | null;
    reportMarkdown?: string | null;
    citationsJson?: string | null;
    errorMessage?: string | null;
  }
): Promise<void> {
  try {
    await db
      .update(deepResearchJobs)
      .set({
        status: patch.status,
        stepsJson: patch.stepsJson ?? null,
        reportMarkdown: patch.reportMarkdown ?? null,
        citationsJson: patch.citationsJson ?? null,
        errorMessage: patch.errorMessage ?? null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(deepResearchJobs.userId, userId), eq(deepResearchJobs.interactionId, interactionId))
      );
  } catch (error) {
    console.error('SQL error in updateDeepResearchJob:', error);
    throw new Error('Unable to update deep research job', { cause: error });
  }
}

export async function createDocumentAnalysis(input: {
  userId: number;
  workspaceId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  mode: string;
  prompt: string;
  reply: string;
  structuredJson?: string | null;
}): Promise<DocumentAnalysisRow> {
  try {
    const [row] = await db
      .insert(documentAnalyses)
      .values({
        userId: input.userId,
        workspaceId: input.workspaceId,
        fileName: input.fileName.slice(0, 220),
        mimeType: input.mimeType,
        fileSize: input.fileSize,
        mode: input.mode,
        prompt: input.prompt.slice(0, 2000),
        reply: input.reply,
        structuredJson: input.structuredJson ?? null,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('SQL error in createDocumentAnalysis:', error);
    throw new Error('Unable to save document analysis', { cause: error });
  }
}

export async function listDocumentAnalyses(
  userId: number,
  workspaceId: string
): Promise<DocumentAnalysisRow[]> {
  try {
    return await db
      .select()
      .from(documentAnalyses)
      .where(and(eq(documentAnalyses.userId, userId), eq(documentAnalyses.workspaceId, workspaceId)))
      .orderBy(desc(documentAnalyses.createdAt))
      .limit(25);
  } catch (error) {
    console.error('SQL error in listDocumentAnalyses:', error);
    throw new Error('Unable to retrieve document analyses', { cause: error });
  }
}

export async function deleteDocumentAnalysis(userId: number, id: number): Promise<boolean> {
  try {
    const deleted = await db
      .delete(documentAnalyses)
      .where(and(eq(documentAnalyses.id, id), eq(documentAnalyses.userId, userId)))
      .returning({ id: documentAnalyses.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('SQL error in deleteDocumentAnalysis:', error);
    throw new Error('Unable to delete document analysis', { cause: error });
  }
}
