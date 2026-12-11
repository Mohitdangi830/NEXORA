import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  query,
  where,
  limit,
  increment,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { PROJECT_COVER_ALPHA } from './assets';
import type {
  AccentColor,
  AutomationRule,
  Idea,
  Invitation,
  Project,
  WorkspaceRole,
} from '../types/nexora';

export function makeId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export function sanitizeUrl(url: string | undefined | null): string {
  const trimmed = (url ?? '').trim().slice(0, 500);
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function toLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toLocalRemindAt(dateStr?: string | null, defaultTime = '09:00'): string {
  const clean = (dateStr ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(clean)) {
    return clean.slice(0, 16);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return `${clean}T${defaultTime}`;
  }
  const tomorrow = new Date(Date.now() + 86400000);
  return `${toLocalDateIso(tomorrow)}T${defaultTime}`;
}

export function safeFileHref(url: string | undefined | null): string {
  const trimmed = (url ?? '').trim();
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/api/vault/files/')
  ) {
    return trimmed;
  }
  return '';
}

export async function ensureUserProfileAndPersonalWorkspace(user: User): Promise<{
  defaultWorkspaceId: string;
}> {
  const userRef = doc(db, 'users', user.uid);
  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Builder', 120),
        email: clampStr(user.email || '', 200),
        photoURL: clampStr(user.photoURL || '', 1000),
        bio: '',
        theme: 'dark',
        accentColor: 'violet',
        density: 'comfortable',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }

  // Check existing memberships
  const membershipsPath = `users/${user.uid}/memberships`;
  let existingWorkspaces: string[] = [];
  try {
    const mSnap = await getDocs(query(collection(db, membershipsPath), limit(25)));
    existingWorkspaces = mSnap.docs.map((d) => d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, membershipsPath);
  }

  if (existingWorkspaces.length > 0) {
    return { defaultWorkspaceId: existingWorkspaces[0] };
  }

  // Create initial personal workspace atomically
  const workspaceId = await createWorkspace(user, {
    name: `${(user.displayName || 'Personal').split(' ')[0]}'s HQ`,
    description: 'Private digital headquarters for projects, ideas, tasks, and opportunities.',
    type: 'personal',
    accentColor: 'violet',
  });

  return { defaultWorkspaceId: workspaceId };
}

export async function createWorkspace(
  user: User,
  params: { name: string; description?: string; type: 'personal' | 'team'; accentColor?: AccentColor }
): Promise<string> {
  const workspaceId = makeId('ws');
  const batch = writeBatch(db);
  const wsName = clampStr(params.name, 120) || 'New Workspace';

  batch.set(doc(db, 'workspaces', workspaceId), {
    name: wsName,
    description: clampStr(params.description, 500),
    type: params.type,
    ownerId: user.uid,
    accentColor: params.accentColor || 'violet',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'workspaces', workspaceId, 'members', user.uid), {
    uid: user.uid,
    workspaceId,
    displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Builder', 120),
    photoURL: clampStr(user.photoURL || '', 1000),
    role: 'owner',
    joinedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', user.uid, 'memberships', workspaceId), {
    workspaceId,
    workspaceName: wsName,
    workspaceType: params.type,
    role: 'owner',
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}`);
  }

  await logActivity(workspaceId, user, 'created workspace', 'workspace', wsName);
  return workspaceId;
}

export async function inviteMemberToWorkspace(
  workspaceId: string,
  workspaceName: string,
  user: User,
  inviteeEmail: string,
  role: 'admin' | 'editor' | 'viewer'
): Promise<string> {
  const inviteId = makeId('inv');
  const path = `invitations/${inviteId}`;
  try {
    await setDoc(doc(db, 'invitations', inviteId), {
      workspaceId,
      workspaceName: clampStr(workspaceName, 120),
      inviteeEmail: clampStr(inviteeEmail.toLowerCase(), 200),
      role,
      status: 'pending',
      invitedBy: user.uid,
      invitedByName: clampStr(user.displayName || user.email || 'Member', 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  await logActivity(workspaceId, user, `invited ${inviteeEmail} as ${role}`, 'member', inviteeEmail);
  return inviteId;
}

export async function acceptWorkspaceInvitation(user: User, invitation: Invitation): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'invitations', invitation.id), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'workspaces', invitation.workspaceId, 'members', user.uid), {
    uid: user.uid,
    workspaceId: invitation.workspaceId,
    displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
    photoURL: clampStr(user.photoURL || '', 1000),
    role: invitation.role,
    inviteId: invitation.id,
    joinedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', user.uid, 'memberships', invitation.workspaceId), {
    workspaceId: invitation.workspaceId,
    workspaceName: clampStr(invitation.workspaceName, 120),
    workspaceType: 'team',
    role: invitation.role,
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `invitations/${invitation.id}`);
  }
  await logActivity(invitation.workspaceId, user, 'joined workspace', 'member', user.displayName || user.email || 'Member');
}

export async function declineWorkspaceInvitation(invitationId: string): Promise<void> {
  const path = `invitations/${invitationId}`;
  try {
    await updateDoc(doc(db, 'invitations', invitationId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateMemberRole(
  workspaceId: string,
  memberUid: string,
  role: Exclude<WorkspaceRole, 'owner'>
): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'members', memberUid), {
      role,
      lastActiveAt: serverTimestamp(),
    });
    // Also sync user's membership index if permitted
    await updateDoc(doc(db, 'users', memberUid, 'memberships', workspaceId), {
      role,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(workspaceId: string, memberUid: string): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'members', memberUid));
    await deleteDoc(doc(db, 'users', memberUid, 'memberships', workspaceId)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function logActivity(
  workspaceId: string,
  user: User,
  action: string,
  entityType: string,
  entityTitle: string
): Promise<void> {
  const logId = makeId('act');
  const path = `workspaces/${workspaceId}/activityLogs/${logId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'activityLogs', logId), {
      workspaceId,
      actorId: user.uid,
      actorName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
      action: clampStr(action, 120),
      entityType: clampStr(entityType, 60),
      entityTitle: clampStr(entityTitle, 200),
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Activity logs should never crash primary operations
  }
}

export async function createNotification(
  workspaceId: string,
  user: User,
  payload: { targetUid: string; category: string; title: string; message: string; linkTab?: string }
): Promise<void> {
  const notifId = makeId('ntf');
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'notifications', notifId), {
      workspaceId,
      targetUid: payload.targetUid,
      category: clampStr(payload.category, 60),
      title: clampStr(payload.title, 160),
      message: clampStr(payload.message, 600),
      read: false,
      linkTab: clampStr(payload.linkTab, 60),
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification failure
  }
}

export async function triggerWorkspaceAutomations(
  workspaceId: string,
  user: User,
  triggerName: string,
  context: { title: string; relatedTab?: string; dueDate?: string; onlyRuleId?: string }
): Promise<void> {
  try {
    const rulesQ = query(
      collection(db, 'workspaces', workspaceId, 'automationRules'),
      where('workspaceId', '==', workspaceId),
      where('enabled', '==', true),
      limit(20)
    );
    const snap = await getDocs(rulesQ);
    const matching = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AutomationRule, 'id'>) }))
      .filter((r) => r.trigger === triggerName && (!context.onlyRuleId || r.id === context.onlyRuleId));

    for (const rule of matching) {
      if (rule.action === 'create_reminder') {
        const remId = makeId('rem');
        const remindDate = toLocalRemindAt(context.dueDate);
        await setDoc(doc(db, 'workspaces', workspaceId, 'reminders', remId), {
          workspaceId,
          title: clampStr(`[Auto] Follow up: ${context.title}`, 180),
          notes: `Created by automation rule "${rule.name}".`,
          remindAt: remindDate,
          recurrence: 'One-time',
          status: 'Active',
          targetUid: user.uid,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (rule.action === 'notify_member') {
        await createNotification(workspaceId, user, {
          targetUid: user.uid,
          category: 'Automation',
          title: `Automation triggered: ${rule.name}`,
          message: `${triggerName} — ${context.title}`,
          linkTab: context.relatedTab || 'command',
        });
      } else if (rule.action === 'add_task') {
        const taskId = makeId('tsk');
        await setDoc(doc(db, 'workspaces', workspaceId, 'tasks', taskId), {
          workspaceId,
          title: clampStr(`Review & follow up: ${context.title}`, 180),
          description: `Generated automatically by rule "${rule.name}".`,
          taskType: 'Follow-up',
          assignedTo: user.uid,
          assignedToName: clampStr(user.displayName || user.email || 'Member', 120),
          dueDate: context.dueDate || toLocalDateIso(new Date(Date.now() + 3 * 86400000)),
          priority: 'Medium',
          status: 'Todo',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (rule.action === 'log_activity') {
        await logActivity(workspaceId, user, `automation "${rule.name}" ran for`, 'automation', context.title);
      }

      await updateDoc(doc(db, 'workspaces', workspaceId, 'automationRules', rule.id), {
        runCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Automations run best-effort
  }
}

// SIGNATURE FEATURE: IDEA -> PRODUCT WORKFLOW
export async function convertIdeaToProject(
  workspaceId: string,
  user: User,
  idea: Idea,
  options: {
    targetDeadline?: string;
    technologies?: string[];
    memberIds?: string[];
    milestones?: Array<{ title: string; dueDate?: string }>;
    starterTasks?: Array<{ title: string; priority: 'Low' | 'Medium' | 'High' | 'Critical' }>;
  }
): Promise<string> {
  const projectId = makeId('prj');
  const ownerName = clampStr(user.displayName || user.email?.split('@')[0] || 'Builder', 120);
  const coverImage = PROJECT_COVER_ALPHA;

  const projectPayload: Omit<Project, 'id' | 'createdAt' | 'updatedAt'> = {
    workspaceId,
    name: clampStr(idea.title, 140),
    description: clampStr(idea.description || '', 2000),
    coverImage,
    category: clampStr(idea.category || 'Software', 60),
    technologies: (options.technologies || idea.tags || []).slice(0, 15),
    ownerId: user.uid,
    ownerName,
    memberIds: (options.memberIds && options.memberIds.length > 0 ? options.memberIds : [user.uid]).slice(0, 20),
    startDate: toLocalDateIso(),
    targetDeadline: clampStr(options.targetDeadline || '', 40),
    status: 'Planning',
    priority: idea.priority || 'Medium',
    notes: clampStr(idea.implementationPlan || '', 5000),
    progress: 10,
    sourceIdeaId: idea.id,
    version: '0.1.0',
    createdBy: user.uid,
  };

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'projects', projectId), {
      ...projectPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'workspaces', workspaceId, 'ideas', idea.id), {
      status: 'In Development',
      relatedProjectId: projectId,
      updatedAt: serverTimestamp(),
    });

    const milestones =
      options.milestones && options.milestones.length > 0
        ? options.milestones
        : [
            { title: 'Architecture & Scope Lock', dueDate: options.targetDeadline || '' },
            { title: 'MVP Core Implementation', dueDate: options.targetDeadline || '' },
            { title: 'Testing & Launch Readiness', dueDate: options.targetDeadline || '' },
          ];

    for (const ms of milestones.slice(0, 6)) {
      const msId = makeId('ms');
      await setDoc(doc(db, 'workspaces', workspaceId, 'projectMilestones', msId), {
        workspaceId,
        projectId,
        title: clampStr(ms.title, 160),
        dueDate: clampStr(ms.dueDate, 40),
        status: 'Pending',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const starterTasks =
      options.starterTasks && options.starterTasks.length > 0
        ? options.starterTasks
        : [
            { title: `Draft technical specification for ${idea.title}`, priority: 'High' as const },
            { title: `Set up repository & core scaffold for ${idea.title}`, priority: 'Medium' as const },
            { title: `Define milestone deliverables and assign roles`, priority: 'Medium' as const },
          ];

    for (const t of starterTasks.slice(0, 8)) {
      const taskId = makeId('tsk');
      await setDoc(doc(db, 'workspaces', workspaceId, 'tasks', taskId), {
        workspaceId,
        title: clampStr(t.title, 180),
        description: `Created during Idea-to-Product transition from "${idea.title}".`,
        taskType: 'Project',
        assignedTo: user.uid,
        assignedToName: ownerName,
        dueDate: clampStr(options.targetDeadline || '', 40),
        priority: t.priority || 'Medium',
        status: 'Todo',
        projectId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await logActivity(workspaceId, user, 'converted idea to project', 'project', idea.title);
    await triggerWorkspaceAutomations(workspaceId, user, 'idea_approved', {
      title: idea.title,
      relatedTab: 'projects',
      dueDate: options.targetDeadline,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/projects/${projectId}`);
  }

  return projectId;
}
